import "server-only";

import { getResend } from "@/shared/lib/services/resend.client";

/**
 * Resend's `email.received` event carries the email's metadata only (ids,
 * from, to, subject): the body and headers come from its Received emails
 * API. A failed fetch throws, so the route answers 500 and Resend delivers
 * the event again.
 */
export async function fetchReceivedEmailFlow(
  emailId: string
): Promise<{
  html: string | null;
  text: string | null;
  headers: Record<string, string> | null;
  messageId: string | null;
}> {
  const { data, error } = await getResend().emails.receiving.get(emailId);
  if (error || !data) {
    throw new Error(
      `Couldn't fetch inbound email ${emailId} from Resend: ${error?.message ?? "no data"}`
    );
  }
  return {
    html: data.html ?? null,
    text: data.text ?? null,
    headers: data.headers ?? null,
    messageId: data.message_id || null,
  };
}
