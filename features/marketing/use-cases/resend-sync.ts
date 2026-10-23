import { recordMarketingUnsubscribe } from "@/features/customers/use-cases";
import * as customerWrites from "@/features/customers/queries/customers.writes";
import { normalizeEmail } from "@/shared/domain/contact";
import type { UseCase } from "@/shared/lib/use-case";

/**
 * Records what a push to Resend found (syncCustomersToResendFlow). The push
 * counts only if the customer hasn't changed since it was read: a change made
 * meanwhile waits for the next sync, with Resend's id kept so that push
 * updates the contact rather than creating it.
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
    if (input.resendContactId && customer.resendContactId !== input.resendContactId) {
      await customerWrites.updateCustomer(ctx.tx, customer.id, {
        resendContactId: input.resendContactId,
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
 * complaint, or a contact deleted in Resend) at `at`. Each customer with one
 * stops getting marketing; a newer consent, or an address KOS doesn't know,
 * changes nothing. Safe to repeat on a redelivery.
 */
export const recordResendUnsubscribes: UseCase<
  { emails: string[]; at: Date },
  { emails: number }
> = async (ctx, input) => {
  const emails = [
    ...new Set(input.emails.map((e) => normalizeEmail(e)).filter((e): e is string => e !== null)),
  ];
  for (const email of emails) {
    await recordMarketingUnsubscribe(ctx, { email, at: input.at });
  }
  return { emails: emails.length };
};
