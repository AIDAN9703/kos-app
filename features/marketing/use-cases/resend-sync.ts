import { recordMarketingUnsubscribe } from "@/features/customers/use-cases";
import * as customerWrites from "@/features/customers/queries/customers.writes";
import { normalizeEmail } from "@/shared/domain/contact";
import type { UseCase } from "@/shared/lib/use-case";

/**
 * Records what a push to Resend found (syncCustomersToResendFlow). The push
 * counts only if the customer hasn't changed since it was read: a change made
 * meanwhile waits for the next sync, with Resend's id kept so that push
 * updates the contact rather than creating it. It waits even when something
 * marked the row synced meanwhile (a webhook's unsubscribe that Resend
 * already held): this push went out after that and may have overwritten it,
 * so the next sync tells Resend again.
 *
 * `unsubscribedInResend`: the customer is subscribed here, but Resend has them
 * unsubscribed (a click in an email sent from Resend's dashboard, a missed
 * webhook, a contact deleted there). Resend's word wins: the unsubscribe is
 * recorded here (recordMarketingUnsubscribe), and since Resend already says
 * so, the customer counts as synced.
 */
export const recordResendSync: UseCase<
  {
    customerId: string;
    readUpdatedAt: Date;
    resendContactId: string | null;
    unsubscribedInResend: boolean;
  },
  { synced: boolean }
> = async (ctx, input) => {
  const customer = await customerWrites.lockCustomer(ctx.tx, input.customerId);
  if (customer.updatedAt.getTime() !== input.readUpdatedAt.getTime()) {
    const newId =
      input.resendContactId !== null && customer.resendContactId !== input.resendContactId;
    if (newId || customer.resendSyncedAt !== null) {
      await customerWrites.updateCustomer(ctx.tx, customer.id, {
        ...(newId ? { resendContactId: input.resendContactId } : {}),
        resendSyncedAt: null,
        updatedAt: customer.updatedAt,
      });
    }
    return { synced: false };
  }

  if (input.unsubscribedInResend && customer.email) {
    await recordMarketingUnsubscribe(ctx, { email: customer.email, at: ctx.now });
  }
  await customerWrites.updateCustomer(ctx.tx, customer.id, {
    resendContactId: input.resendContactId,
    resendSyncedAt: ctx.now,
    // Marking the push done isn't a change to the customer.
    updatedAt: input.unsubscribedInResend ? ctx.now : customer.updatedAt,
  });
  return { synced: true };
};

/**
 * Resend's webhook said these addresses unsubscribed (their own click, a spam
 * complaint, a contact deleted in Resend, or a campaign email that bounced for
 * good) at `at`. Each customer with one stops getting marketing; a newer
 * consent, or an address KOS doesn't know, changes nothing. Safe to repeat on
 * a redelivery.
 * - `bounced`: kept as the source "resend:bounced".
 * - `inResend`: Resend's own contact already holds the unsubscribe, so the
 *   row counts as synced when nothing else on it waits and it came after
 *   KOS's last push (recordMarketingUnsubscribe).
 */
export const recordResendUnsubscribes: UseCase<
  {
    emails: string[];
    at: Date;
    bounced?: boolean;
    inResend?: { contactId: string; deleted: boolean } | null;
  },
  { emails: number }
> = async (ctx, input) => {
  const emails = [
    ...new Set(input.emails.map((e) => normalizeEmail(e)).filter((e): e is string => e !== null)),
  ];
  for (const email of emails) {
    await recordMarketingUnsubscribe(ctx, {
      email,
      at: input.at,
      bounced: input.bounced ?? false,
      inResend: input.inResend ?? null,
    });
  }
  return { emails: emails.length };
};
