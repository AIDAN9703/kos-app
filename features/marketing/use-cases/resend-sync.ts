import { recordMarketingUnsubscribe } from "@/features/customers/use-cases";
import type { CustomerRow } from "@/features/customers/customer.types";
import * as customerWrites from "@/features/customers/queries/customers.writes";
import { logEvent } from "@/features/history/log";
import { normalizeEmail } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";

/** The customer, locked, or null once they've been deleted: the sync read them a while ago. */
async function lockIfThere(ctx: Ctx, customerId: string): Promise<CustomerRow | null> {
  try {
    return await customerWrites.lockCustomer(ctx.tx, customerId);
  } catch (error) {
    if (error instanceof AccessDenied) return null;
    throw error;
  }
}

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
 *
 * `reconsented`: the push may have lifted an older unsubscribe in Resend, on
 * the strength of a yes given since. The history keeps that it did, so the
 * same yes never lifts a later one (contacts.reads' RECONSENTED).
 *
 * `gone`: the customer was deleted while the push was on its way, so the
 * flow has to take the contact out of Resend again.
 */
export const recordResendSync: UseCase<
  {
    customerId: string;
    readUpdatedAt: Date;
    resendContactId: string | null;
    unsubscribedInResend: boolean;
    reconsented?: boolean;
  },
  { synced: boolean; gone?: boolean }
> = async (ctx, input) => {
  const customer = await lockIfThere(ctx, input.customerId);
  if (!customer) return { synced: false, gone: true };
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
  if (input.reconsented && !input.unsubscribedInResend) {
    await logEvent(ctx, {
      customerId: customer.id,
      type: EVENT_TYPES.MARKETING_RESUBSCRIBED,
      summary: "Marketing email: back on the list, as they asked",
    });
  }
  return { synced: true };
};

/**
 * Someone the rule leaves out is off Resend's lists (takeOffLists). Their
 * contact is forgotten here, so there's nothing more to take out, and they
 * wait again: if the rule lets them back in, the next sync puts them back.
 * Not a change to the customer. A contact found for them meanwhile is kept,
 * for the next sync to take out. Safe to repeat.
 */
export const recordOffLists: UseCase<
  { customerId: string; resendContactId: string | null },
  void
> = async (ctx, input) => {
  const customer = await lockIfThere(ctx, input.customerId);
  if (!customer || customer.resendContactId !== input.resendContactId) return;
  await customerWrites.updateCustomer(ctx.tx, customer.id, {
    resendContactId: null,
    resendSyncedAt: null,
    updatedAt: customer.updatedAt,
  });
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
