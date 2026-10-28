import type { MessageChannel } from "@/shared/domain/values";
import type { OutgoingMessage } from "./send";

/**
 * Pure rules for where a message goes and whether it may go at all (section
 * 7). One rule for every email and text, replacing the old email and payout
 * services' gates. twilio.service.ts keeps its own as well, which also covers
 * Verify's sign-in codes.
 */

/** Resend's test inbox: mail sent there is accepted and goes no further. */
export const TEST_INBOX = "delivered@resend.dev";

/** ADMIN_ALERT_EMAIL is a comma-separated list. Lowercased, blanks dropped. */
export function alertAddresses(raw: string | null | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((a) => a.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Where a message really goes:
 * - In production, to the address given.
 * - Texts outside production only with allowRealSms; otherwise skipped
 *   ("not_production") and logged by the sender.
 * - Email to a Resend test address (`…@resend.dev`) always goes as is.
 * - Team email outside production goes to ADMIN_ALERT_EMAIL's addresses as is.
 *   Any other team address (a staff owner's inbox) goes to the test inbox:
 *   off production a real staff member is never mailed, and nothing falls
 *   back to the company inbox.
 * - Guest, owner, crew and account email outside production goes to the test
 *   inbox unless allowRealEmail. The sender records the swap in redirected_to.
 */
export function resolveDelivery(
  address: string,
  channel: MessageChannel,
  audience: OutgoingMessage["audience"],
  env: {
    production: boolean;
    allowRealEmail: boolean;
    allowRealSms: boolean;
    adminAlertEmail: string | null;
  }
): { deliverTo: string | null; redirected: boolean; skippedReason: string | null } {
  const to = address.trim();
  if (!to) return { deliverTo: null, redirected: false, skippedReason: "no_recipient" };
  const asIs = { deliverTo: to, redirected: false, skippedReason: null };

  if (channel === "SMS") {
    return env.production || env.allowRealSms
      ? asIs
      : { deliverTo: null, redirected: false, skippedReason: "not_production" };
  }

  if (env.production || to.toLowerCase().endsWith("@resend.dev")) return asIs;
  if (audience === "team") {
    if (alertAddresses(env.adminAlertEmail).includes(to.toLowerCase())) return asIs;
  } else if (env.allowRealEmail) {
    return asIs;
  }
  return { deliverTo: TEST_INBOX, redirected: true, skippedReason: null };
}

/** The consent columns of the customer a message is for. */
export interface ConsentFacts {
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
  marketingConsentAt: Date | null;
  marketingUnsubscribedAt: Date | null;
}

/**
 * The consent a message needs: the one asked for, and for every text to a
 * guest (rule 14.1) or an owner (PORTALS 7.3, the owner account's own
 * consent), SMS consent, whether or not the caller asked.
 */
export function requiredConsent(
  m: Pick<OutgoingMessage, "channel" | "audience" | "requireConsent">
): "sms" | "marketing" | null {
  if (m.requireConsent) return m.requireConsent;
  return m.channel === "SMS" && (m.audience === "guest" || m.audience === "owner") ? "sms" : null;
}

/**
 * Why a message may not go, or null when it may:
 * - a text needs SMS consent and no STOP (rule 14.1). A STOP always wins:
 *   the carrier blocks the number until the guest texts START.
 * - marketing needs consent and no unsubscribe since it was given (14.2)
 * With no customer to check, it doesn't go.
 */
export function consentSkipReason(
  required: "sms" | "marketing" | null,
  facts: ConsentFacts | null
): string | null {
  if (!required) return null;
  if (!facts) return "no_customer";
  if (required === "sms") {
    if (facts.smsOptedOutAt) return "sms_opted_out";
    return facts.smsConsentAt ? null : "no_sms_consent";
  }
  const consent = facts.marketingConsentAt;
  const unsubscribed = facts.marketingUnsubscribedAt;
  if (unsubscribed && (!consent || unsubscribed >= consent)) return "marketing_unsubscribed";
  return consent ? null : "no_marketing_consent";
}
