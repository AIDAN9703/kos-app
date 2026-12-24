import { randomUUID } from "node:crypto";
import { db } from "@/database/client";
import { recordSmsKeyword } from "@/features/customers/use-cases";
import type { JobResult } from "@/features/jobs/job.types";
import {
  MARKETING_FROM,
  MARKETING_REPLY_TO,
  marketingIsProduction,
} from "@/features/marketing/marketing.config";
import { RULES } from "@/shared/domain/policy";
import type { MessageChannel } from "@/shared/domain/values";
import { systemActor } from "@/shared/lib/auth/actor";
import { deliverEmail } from "@/shared/lib/services/email-transport";
import { sendSms } from "@/shared/lib/services/twilio.service";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { consentSkipReason, requiredConsent, resolveDelivery, TEST_INBOX } from "./deliver";
import { messagingEnv } from "./env";
import { getRecipientConsent, listRetryableMessages } from "./queries/messages.reads";
import {
  abandonMessage,
  claimMessage,
  failStuckMessages,
  finishMessage,
  STALE_SENDING_MINUTES,
} from "./queries/messages.writes";
import {
  isTemplateName,
  renderEmail,
  renderSms,
  type RenderedEmail,
  type TemplateData,
  type TemplateName,
} from "./templates";

/** One email or text to send, once per dedupe key (section 7). */
export interface OutgoingMessage<T extends TemplateName = TemplateName> {
  dedupeKey: string;
  channel: MessageChannel;
  template: T;
  data: TemplateData[T];
  to: { address: string; name?: string | null };
  /** "crew": a KOS captain or crew member, sent like owner mail (resolveDelivery). */
  audience: "guest" | "owner" | "crew" | "team" | "auth";
  links: {
    customerId?: string;
    tripId?: string;
    inquiryId?: string;
    ownerAccountId?: string;
    /** The campaign a text belongs to: one per person (message_campaign_customer_idx). */
    campaignId?: string;
  };
  requireConsent?: "sms" | "marketing" | "sms_marketing";
  /** A text only: how long Twilio may keep trying to deliver it. */
  validSeconds?: number;
}

/** "refused": a text to a number that can't get any, which no other try would change. */
export type SendResult = "sent" | "duplicate" | "skipped" | "redirected" | "refused" | "failed";

/**
 * What a message row's `data` holds: the template payload, so a retry
 * re-renders the same message, plus what the retry needs to send it the same
 * way (the audience decides the safety rule; the consent is checked again).
 */
interface StoredMessage {
  audience: OutgoingMessage["audience"];
  requireConsent: OutgoingMessage["requireConsent"] | null;
  toName: string | null;
  /** Null when the payload carried a secret (a sign-in code or link) and the row is never retried. */
  payload: unknown;
}

function isStoredMessage(data: unknown): data is StoredMessage {
  if (typeof data !== "object" || data === null) return false;
  const d = data as Record<string, unknown>;
  return (
    (d.audience === "guest" ||
      d.audience === "owner" ||
      d.audience === "crew" ||
      d.audience === "team" ||
      d.audience === "auth") &&
    "payload" in d &&
    d.payload !== null
  );
}

/**
 * How a marketing email goes out: from Marketing's address, as campaigns do, and with the headers
 * that put an Unsubscribe button in the person's mail app (RFC 8058: one press, no page to open).
 */
const marketingMail = (oneClick: string) => ({
  from: MARKETING_FROM,
  replyTo: MARKETING_REPLY_TO,
  headers: {
    "List-Unsubscribe": `<${oneClick}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
});

/** Where Twilio says what became of a text. Only the live site has an address it can reach. */
const textStatusUrl = (messageId: string): string | undefined => {
  if (!messagingEnv().production) return undefined;
  const url = `${getBaseUrl()}/api/webhook/twilio/status?m=${messageId}`;
  return url.startsWith("https://") ? url : undefined;
};

const errorText = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).slice(0, 1000);

/**
 * One try at one message: render, claim the row, check consent, resolve where
 * it goes, deliver, mark the row. It renders first (the template is pure) so
 * the claim can store the subject; a template that throws still gets its row,
 * marked FAILED, so the retry job sends it once the template is fixed.
 */
async function attempt(m: OutgoingMessage, stored: StoredMessage): Promise<SendResult> {
  let email: RenderedEmail | null = null;
  let sms: string | null = null;
  let renderError: string | null = null;
  try {
    if (m.channel === "EMAIL") email = renderEmail(m.template, m.data);
    else sms = renderSms(m.template, m.data);
  } catch (error) {
    renderError = errorText(error);
  }

  const claim = await inTransaction((tx) =>
    claimMessage(tx, {
      dedupeKey: m.dedupeKey,
      channel: m.channel,
      template: m.template,
      toAddress: m.to.address,
      subject: email?.subject ?? null,
      data: stored,
      links: m.links,
    })
  );
  if (!claim) return "duplicate";
  const finish = (r: Omit<Parameters<typeof finishMessage>[2], "at">) =>
    inTransaction((tx) => finishMessage(tx, claim.id, { ...r, at: new Date() }));

  if (renderError !== null) {
    console.error(`[message] Couldn't render ${m.template} (${m.dedupeKey}): ${renderError}`);
    await finish({ status: "FAILED", error: `Couldn't render: ${renderError}` });
    return "failed";
  }

  const consent = requiredConsent(m);
  const consentProblem = consent
    ? consentSkipReason(consent, await getRecipientConsent(db, m.links, m.audience))
    : null;
  if (consentProblem) {
    await finish({ status: "SKIPPED", skippedReason: consentProblem });
    return "skipped";
  }

  // Offers by text leave from the live site only: a build on a laptop never sends one.
  const env = messagingEnv();
  const live = consent === "sms_marketing" ? marketingIsProduction() : env.production;
  const route = resolveDelivery(m.to.address, m.channel, m.audience, {
    ...env,
    production: live,
    allowRealSms: env.allowRealSms && consent !== "sms_marketing",
  });
  if (!route.deliverTo) {
    if (route.skippedReason === "not_production") {
      console.info(
        `[dev] Text not sent to ${m.to.address} (set ALLOW_REAL_SMS=1 to send):\n${sms}`
      );
    }
    await finish({ status: "SKIPPED", skippedReason: route.skippedReason });
    return "skipped";
  }
  if (route.redirected && email) {
    // A held email's text is logged, so its code or links (sign-in, quote, invite) can
    // still be used off production.
    console.info(
      `[dev] "${email.subject}" for ${m.to.address} went to ${TEST_INBOX} instead:\n${email.text}`
    );
  }

  let providerMessageId: string | null = null;
  try {
    if (email) {
      const sent = await deliverEmail({
        to: route.deliverTo,
        subject: email.subject,
        html: email.html,
        text: email.text,
        ...(email.attachments ? { attachments: email.attachments } : {}),
        ...(email.oneClickUnsubscribe ? marketingMail(email.oneClickUnsubscribe) : {}),
        idempotencyKey: claim.id,
      });
      providerMessageId = sent.id;
    } else {
      // twilio.service adds "Reply STOP to opt out." to every text.
      const sent = await sendSms(route.deliverTo, sms ?? "", {
        statusCallback: textStatusUrl(claim.id),
        validSeconds: m.validSeconds,
      });
      if (sent.optedOut) {
        // Twilio 21610: the number replied STOP. Record it on the customer, and never retry.
        await runUseCase(
          recordSmsKeyword,
          { phone: m.to.address, keyword: "STOP" },
          systemActor("twilio_opted_out")
        ).catch((error) => console.error("[message] Couldn't record the SMS opt-out", error));
        await finish({ status: "SKIPPED", skippedReason: "sms_opted_out" });
        return "skipped";
      }
      if (sent.unknown || sent.badNumber) {
        // It may have gone out, and Twilio has no idempotency key; or the number can't get
        // texts. Never a second try.
        console.error(`[message] ${m.template} to ${m.to.address}: ${sent.error}`);
        await inTransaction((tx) =>
          abandonMessage(tx, claim.id, {
            error: sent.error ?? "No answer from Twilio",
            attemptLimit: RULES.messageRetryLimit,
            at: new Date(),
          })
        );
        return sent.badNumber ? "refused" : "failed";
      }
      if (!sent.success) throw new Error(sent.error ?? "Twilio refused the text");
      providerMessageId = sent.sid ?? null;
    }
  } catch (error) {
    const reason = errorText(error);
    console.error(`[message] ${m.template} to ${m.to.address} failed: ${reason}`);
    await finish({ status: "FAILED", error: reason });
    return "failed";
  }

  await finish({
    status: "SENT",
    providerMessageId,
    redirectedTo: route.redirected ? route.deliverTo : null,
  });
  return route.redirected ? "redirected" : "sent";
}

function storedFor(m: OutgoingMessage, payload: unknown): StoredMessage {
  return {
    audience: m.audience,
    requireConsent: m.requireConsent ?? null,
    toName: m.to.name ?? null,
    payload,
  };
}

/** attempt(), with every error caught: a message must never break the event that sent it. */
async function attemptSafely(m: OutgoingMessage, stored: StoredMessage): Promise<SendResult> {
  try {
    return await attempt(m, stored);
  } catch (error) {
    console.error(`[message] ${m.template} (${m.dedupeKey}) failed: ${errorText(error)}`);
    return "failed";
  }
}

/**
 * The only place mail and texts leave from. Claims the message row, checks
 * consent, renders, delivers and marks the row. Called from ctx.after or a job;
 * never throws. Generic so the `template` literal decides the `data` type.
 *
 * "duplicate" means a row with this key is already sent, in flight or was
 * skipped: nothing goes out. A FAILED row is claimed again, and sent.
 */
export async function sendMessage<T extends TemplateName>(
  m: OutgoingMessage<T>
): Promise<SendResult> {
  return attemptSafely(m as OutgoingMessage, storedFor(m as OutgoingMessage, m.data));
}

/**
 * Auth emails: writes a message row but sends right away, with no dedupe.
 * True when it went out. Its rows (key `now:…`) are never retried, and an
 * account template's payload isn't stored, since it carries a sign-in code
 * or link.
 */
export async function sendNow<T extends TemplateName>(
  m: Omit<OutgoingMessage<T>, "dedupeKey">
): Promise<boolean> {
  const message = { ...m, dedupeKey: `now:${randomUUID()}` } as OutgoingMessage;
  const secret = message.template.startsWith("auth.");
  const result = await attemptSafely(message, storedFor(message, secret ? null : m.data));
  return result === "sent" || result === "redirected" || result === "duplicate";
}

/** How far back the retry job looks: older failures are left as they are. */
const RETRY_LOOKBACK_HOURS = RULES.alertLookbackHours;
const RETRY_BATCH = 100;

/**
 * Templates a time-based job sends again on every tick while they're still due
 * (balance-reminders, trip-details, thank-you, welcome-email, campaign-texts), from the trip or the
 * person as they are then. The retry job leaves their failures to that job: its stored
 * copy can be stale, such as a balance reminder after the guest paid, trip details
 * after a cancellation, or a welcome with a code that has since ended.
 */
const JOB_DRIVEN_TEMPLATES: readonly TemplateName[] = [
  "guest.balance_reminder",
  "guest.balance_due",
  "guest.trip_details",
  "guest.thank_you",
  "guest.welcome",
  "guest.campaign_text",
  "guest.offer_texts_on",
];

/**
 * Job retry-messages: FAILED rows with attempts < 5, and stale SENDING emails,
 * from the last 48 hours, except the job-driven templates. Each is claimed
 * again (which counts the attempt), re-rendered from its stored payload and
 * sent under the same rules. A stale text isn't sent again, since it may have
 * gone out (Twilio has no idempotency key). Stale rows this job won't send are
 * marked FAILED first, so none reads "sending" forever.
 */
export async function retryFailedMessagesFlow(now: Date): Promise<JobResult> {
  const staleBefore = new Date(now.getTime() - STALE_SENDING_MINUTES * 60_000);
  const createdAfter = new Date(now.getTime() - RETRY_LOOKBACK_HOURS * 3_600_000);
  const attemptLimit = RULES.messageRetryLimit;
  const skipTemplates = JOB_DRIVEN_TEMPLATES;
  const counts: Record<string, number> = {
    candidates: 0,
    sent: 0,
    redirected: 0,
    skipped: 0,
    refused: 0,
    failed: 0,
    duplicate: 0,
    unusable: 0,
    stuck: 0,
  };

  counts.stuck = await inTransaction((tx) =>
    failStuckMessages(tx, {
      staleBefore,
      createdAfter,
      attemptLimit,
      skipTemplates,
      at: new Date(),
    })
  );
  const rows = await listRetryableMessages(db, {
    staleBefore,
    createdAfter,
    attemptLimit,
    skipTemplates,
    limit: RETRY_BATCH,
  });
  counts.candidates = rows.length;

  for (const row of rows) {
    if (!isTemplateName(row.template) || !isStoredMessage(row.data)) {
      counts.unusable += 1;
      await inTransaction((tx) =>
        abandonMessage(tx, row.id, {
          error: "Can't retry: the row has no stored payload for a known template",
          attemptLimit,
          at: new Date(),
        })
      );
      continue;
    }
    const stored = row.data;
    const message = {
      dedupeKey: row.dedupeKey,
      channel: row.channel,
      template: row.template,
      data: stored.payload,
      to: { address: row.toAddress, name: stored.toName },
      audience: stored.audience,
      links: row.links,
      ...(stored.requireConsent ? { requireConsent: stored.requireConsent } : {}),
    } as OutgoingMessage;
    counts[await attemptSafely(message, stored)] += 1;
  }

  return { ok: true, counts };
}
