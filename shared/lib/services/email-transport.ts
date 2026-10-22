import "server-only";

import { getResend } from "./resend.client";

/**
 * Who transactional mail comes from: today's sender (RESEND_FROM_EMAIL and
 * RESEND_FROM_NAME, as in email.service.ts). Replies go to that address.
 */
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "bookings@kossailing.com";
const FROM_NAME = process.env.RESEND_FROM_NAME || "KOS Yachts";

/**
 * Sends one email through Resend, with the message id as its idempotency key,
 * so a retry of the same message row never sends twice (Resend keeps the key
 * for 24 hours). Returns Resend's id. Throws when Resend refuses or isn't set
 * up: the caller (features/messaging/send.ts) records the error on the row.
 *
 * It sends to the address it's given. Which address that is (the test inbox
 * outside production) is decided before, by resolveDelivery.
 */
export async function deliverEmail(e: {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  idempotencyKey: string;
}): Promise<{ id: string | null }> {
  const { data, error } = await getResend().emails.send(
    {
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to: e.to,
      subject: e.subject,
      html: e.html,
      text: e.text,
      ...(e.replyTo ? { replyTo: e.replyTo } : {}),
    },
    { idempotencyKey: e.idempotencyKey }
  );
  if (error) {
    throw new Error(`Resend refused the email (${error.name}): ${error.message}`);
  }
  return { id: data?.id ?? null };
}
