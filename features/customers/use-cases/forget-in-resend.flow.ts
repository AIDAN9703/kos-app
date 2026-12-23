import type { ErrorResponse } from "resend";
import { TEST_ADDRESS_DOMAIN } from "@/features/marketing/domain/mailable";
import { marketingIsProduction } from "@/features/marketing/marketing.config";
import { usableContactId } from "@/features/marketing/resend-marketing.service";
import { getResend } from "@/shared/lib/services/resend.client";

const TRIES = 3;
const WAIT_MS = 1_000;

const isGone = (error: ErrorResponse) => error.statusCode === 404 || error.name === "not_found";

/**
 * A deleted guest's contact in Resend goes too: campaigns are sent to the
 * lists Resend keeps, so one left there would still be emailed, with nobody
 * in KOS to unsubscribe. Runs after the delete is saved. Resend then reports
 * the contact deleted, which names an address no customer has and changes
 * nothing. One Resend has as unsubscribed stays there (a click KOS never
 * heard of): it isn't emailed, and it stops the next import from writing to
 * them.
 *
 * Off the live site only a guest with a test address is looked at, and only a
 * contact whose own address is one is touched (usableContactId): a copy of
 * the live database holds the ids of real ones. A failed call is tried again,
 * then thrown, so the server log has the contact to remove by hand.
 */
export async function forgetInResendFlow(guest: {
  resendContactId: string;
  email: string | null;
}): Promise<void> {
  if (!marketingIsProduction() && !guest.email?.endsWith(TEST_ADDRESS_DOMAIN)) return;
  const id = await usableContactId(guest.resendContactId);
  if (!id) return;
  const contacts = getResend().contacts;
  let why = "";
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    if (attempt > 1) await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    const found = await contacts.get({ id });
    if (found.data?.unsubscribed || (found.error && isGone(found.error))) return;
    const { error } = found.error ? found : await contacts.remove({ id });
    if (!error || isGone(error)) return;
    why = error.message;
  }
  throw new Error(`Resend still has a deleted guest's contact (${id}): ${why}`);
}
