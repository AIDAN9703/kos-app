import { sendMessage } from "@/features/messaging/send";
import { InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * The in-app Reply's send (PORTALS 6.1 b, 10.1 row 4), shared by a lead's
 * and a trip's: one email or one text to the guest, after commit, through
 * the messaging module, so it's logged on the timeline and held off
 * production (section 7). A text goes only with SMS consent; the send
 * checks it again.
 */

export type ReplyChannel = "EMAIL" | "SMS";

/** The longest reply: an email; a text is cut shorter so it stays a few segments. */
export const REPLY_MAX = { EMAIL: 5000, SMS: 600 } as const;

export interface ReplyGuest {
  customerId: string;
  name: string;
  email: string | null;
  phone: string | null;
  /** Agreed to texts, and no STOP since. */
  canText: boolean;
}

/** A form error whose words are also the toast's (the reply box has one field). */
function refuse(field: string, message: string): never {
  throw new InvalidFields({ [field]: [message] }, message);
}

/** The reply's words, trimmed; refused when empty, or too long for a text. */
export function replyText(text: string, channel: ReplyChannel | "CALL"): string {
  const t = text.trim();
  if (!t) refuse("text", "Write your reply first.");
  if (channel === "SMS" && t.length > REPLY_MAX.SMS) refuse("text", `A text can be ${REPLY_MAX.SMS} characters at most.`);
  return t;
}

/** Refused when this guest can't get a reply this way: no email, no phone, or no consent to texts. */
export function assertReachable(channel: ReplyChannel, g: ReplyGuest): void {
  const first = g.name.trim().split(/\s+/)[0] || "The guest";
  if (channel === "EMAIL" && !g.email) refuse("channel", `${first} has no email address.`);
  if (channel === "SMS" && !g.phone) refuse("channel", `${first} has no phone number.`);
  if (channel === "SMS" && !g.canText) refuse("channel", `${first} hasn't agreed to texts. Send an email instead.`);
}

/**
 * Queues the reply for after commit. `key` makes each reply its own message
 * (reply:<lead or trip>:<event>), so a retry of the same send can't go twice.
 */
export function queueReply(
  ctx: Ctx,
  r: {
    channel: ReplyChannel;
    guest: ReplyGuest;
    text: string;
    tripRef: string | null;
    links: { customerId: string; tripId?: string; inquiryId?: string };
    key: string;
  }
): void {
  const data = { text: r.text, tripRef: r.tripRef };
  const to = r.channel === "EMAIL" ? r.guest.email : r.guest.phone;
  if (!to) return;
  ctx.after(() =>
    sendMessage({
      dedupeKey: r.channel === "EMAIL" ? r.key : `${r.key}:to:${to}`,
      channel: r.channel,
      template: "guest.reply",
      data,
      to: { address: to, name: r.guest.name },
      audience: "guest",
      links: r.links,
      ...(r.channel === "SMS" ? { requireConsent: "sms" as const } : {}),
    })
  );
}
