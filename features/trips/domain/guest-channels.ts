import type { RuleViolation } from "@/shared/lib/errors";

/**
 * How a send can reach the guest (rule 14.1): by email when they have an
 * address, by text when they have a phone, agreed to texts and haven't
 * replied STOP. Pure. The same rule the delivery applies when it sends
 * (features/messaging/deliver.ts), asked up front so a send that can't
 * arrive is refused instead of logged as sent.
 */

/** What's on the guest's customer record that decides it. */
export interface GuestReach {
  name: string;
  email: string | null;
  phone: string | null;
  smsConsentAt: Date | null;
  smsOptedOutAt: Date | null;
}

/** A text can reach them: a phone, agreed to texts, and no STOP since. */
export function canTextGuest(g: Pick<GuestReach, "phone" | "smsConsentAt" | "smsOptedOutAt">): boolean {
  return Boolean(g.phone) && g.smsConsentAt !== null && g.smsOptedOutAt === null;
}

/**
 * Why the channels staff picked can't reach the guest, each one hard: no
 * email address, no phone, no consent to texts, or a STOP. Empty when every
 * channel picked can be delivered. The words name the guest, as a reply's
 * refusal does (queue-reply.ts assertReachable), and say what to do instead.
 */
export function guestChannelProblems(
  want: { email: boolean; sms: boolean },
  g: GuestReach
): RuleViolation[] {
  const v: RuleViolation[] = [];
  const first = g.name.trim().split(/\s+/)[0] || "The guest";
  if (want.email && !g.email) {
    v.push({ code: "NO_EMAIL", message: `${first} has no email address.`, hard: true });
  }
  if (!want.sms) return v;
  const instead = g.email ? " Send it by email instead." : "";
  if (!g.phone) {
    v.push({ code: "NO_PHONE", message: `${first} has no phone number.`, hard: true });
  } else if (g.smsOptedOutAt !== null) {
    v.push({
      code: "SMS_OPTED_OUT",
      message: `${first} replied STOP, so a text won't reach them.${instead}`,
      hard: true,
    });
  } else if (g.smsConsentAt === null) {
    v.push({
      code: "NO_SMS_CONSENT",
      message: `${first} hasn't agreed to texts, so a text won't reach them.${instead}`,
      hard: true,
    });
  }
  return v;
}
