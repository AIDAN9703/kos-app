import { hasUnsubscribed } from "@/features/marketing/domain/mailable";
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
 * The consent a message needs. "marketing": a marketing email, which only an
 * unsubscribe holds back. "sms_and_marketing": a marketing text, which needs both.
 */
export type RequiredConsent = "sms" | "marketing" | "sms_and_marketing";

/**
 * The consent a message needs: the one asked for, and for every text to a
 * guest (rule 14.1) or an owner (PORTALS 7.3, the owner account's own
 * consent), SMS consent, whatever the caller asked. A marketing text needs
 * marketing consent on top of the text agreement, never instead of it, so
 * someone who only agreed to marketing email is never texted.
 */
export function requiredConsent(
  m: Pick<OutgoingMessage, "channel" | "audience" | "requireConsent">
): RequiredConsent | null {
  const textAgreement = m.channel === "SMS" && (m.audience === "guest" || m.audience === "owner");
  if (!textAgreement) return m.requireConsent ?? null;
  return m.requireConsent === "marketing" ? "sms_and_marketing" : "sms";
}

/**
 * Why a message may not go, or null when it may:
 * - a text needs SMS consent and no STOP (rule 14.1). A STOP always wins:
 *   the carrier blocks the number until the guest texts START.
 * - marketing email is on for everyone until they unsubscribe (14.2). Who else is
 *   left out (a broker's client, staff) is for whoever picks the people: mailableSql.
 * - a marketing text needs the text agreement and a yes to marketing on record
 * With no customer to check, it doesn't go.
 */
export function consentSkipReason(
  required: RequiredConsent | null,
  facts: ConsentFacts | null
): string | null {
  if (!required) return null;
  if (!facts) return "no_customer";
  if (required !== "marketing") {
    if (facts.smsOptedOutAt) return "sms_opted_out";
    if (!facts.smsConsentAt) return "no_sms_consent";
    if (required === "sms") return null;
  }
  if (hasUnsubscribed(facts)) return "marketing_unsubscribed";
  return required === "marketing" || facts.marketingConsentAt ? null : "no_marketing_consent";
}
