import "server-only";

import { getResend } from "./resend.client";

/**
 * Who transactional mail comes from: RESEND_FROM_EMAIL and RESEND_FROM_NAME.
 * Replies go to that address. Marketing mail brings its own `from` and `replyTo`.
 */
const FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "bookings@kosyachts.com";
const FROM_NAME = process.env.RESEND_FROM_NAME || "KOS Yachts";
/** "KOS Yachts <bookings@kosyachts.com>" */
export const MAIL_FROM = `${FROM_NAME} <${FROM_EMAIL}>`;

/**
 * Sends one email through Resend, with the message id as its idempotency key,
 * so a retry of the same message row never sends twice (Resend keeps the key
 * for 24 hours). Returns Resend's id. Throws when Resend refuses or isn't set
 * up: the caller (features/messaging/send.ts) records the error on the row.
 *
 * It sends to the address it's given. Which address that is (the test inbox
 * outside production) is decided before, by resolveDelivery.
 *
 * An attachment's text is sent base64 (UTF-8), as Resend's API takes it.
 */
export async function deliverEmail(e: {
  to: string;
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: readonly { filename: string; contentType: string; content: string }[];
  idempotencyKey: string;
}): Promise<{ id: string | null }> {
  const { data, error } = await getResend().emails.send(
    {
      from: e.from ?? MAIL_FROM,
      to: e.to,
      subject: e.subject,
      html: e.html,
      text: e.text,
      ...(e.replyTo ? { replyTo: e.replyTo } : {}),
      ...(e.headers ? { headers: e.headers } : {}),
      ...(e.attachments?.length
        ? {
            attachments: e.attachments.map((a) => ({
              filename: a.filename,
              contentType: a.contentType,
              content: Buffer.from(a.content, "utf8").toString("base64"),
            })),
          }
        : {}),
    },
    { idempotencyKey: e.idempotencyKey }
  );
  if (error) {
    throw new Error(`Resend refused the email (${error.name}): ${error.message}`);
  }
  return { id: data?.id ?? null };
}
