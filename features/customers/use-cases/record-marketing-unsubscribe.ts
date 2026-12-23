import { logEvent } from "@/features/history/log";
import { hasUnsubscribed, isOwnYes } from "@/features/marketing/domain/mailable";
import { normalizeEmail } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import type { NewCustomer } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";

/**
 * The unsubscribe's time is Resend's clock, the last push's is KOS's: an
 * unsubscribe counts as after the push only by more than this.
 */
const CLOCK_MARGIN_MS = 60_000;

/**
 * A Resend unsubscribe (rule 14.2): the customer with that email stops getting
 * marketing from `at`, whether or not they ever had a yes on record. One that
 * reaches KOS after the person's own newer yes (the News switch) changes
 * nothing; a newer yes that may not be theirs (the news form, an import, a
 * booking) doesn't stand in its way, and it counts from now so it is the
 * newer of the two. An unknown email is ignored. A redelivery finds them
 * already out and changes nothing.
 *
 * `bounced`: a campaign email to them bounced for good. The event's source is
 * then "resend:bounced" rather than "resend".
 *
 * `inResend`: Resend itself already holds this unsubscribe on that contact
 * (its contact.updated or contact.deleted). When it is the contact KOS last
 * synced, nothing else on the row is waiting for Resend, and the unsubscribe
 * came after KOS last pushed this contact (with a minute to spare for the two
 * clocks), the row counts as synced: there is nothing to push, so no campaign
 * waits on it. A deleted contact's id is forgotten, as the sync would.
 * Anything else goes to Resend with the next sync: another contact, a change
 * still waiting, a spam complaint, a bounce, or an unsubscribe from before
 * KOS's last push, which may have overwritten it in Resend with "subscribed"
 * (a sync that read the contact just before the click, or a late webhook).
 */
export const recordMarketingUnsubscribe: UseCase<
  {
    email: string;
    at: Date;
    bounced?: boolean;
    inResend?: { contactId: string; deleted: boolean } | null;
  },
  void
> = async (ctx, input) => {
  const email = normalizeEmail(input.email);
  if (!email) return;
  const found = await customerReads.findCustomerByEmail(ctx.tx, email);
  if (!found) return;
  const customer = await customerWrites.lockCustomer(ctx.tx, found.id);
  const yesIsNewer = customer.marketingConsentAt !== null && customer.marketingConsentAt > input.at;
  if (hasUnsubscribed(customer)) return;
  if (yesIsNewer && isOwnYes(customer.marketingConsentSource)) return;
  const at = yesIsNewer ? ctx.now : input.at;

  const inResend = input.inResend ?? null;
  const settled =
    inResend !== null &&
    customer.resendSyncedAt !== null &&
    customer.resendSyncedAt.getTime() + CLOCK_MARGIN_MS < input.at.getTime() &&
    customer.resendContactId !== null &&
    customer.resendContactId === inResend.contactId;
  const synced: Partial<NewCustomer> = settled
    ? { resendSyncedAt: ctx.now, ...(inResend.deleted ? { resendContactId: null } : {}) }
    : {};
  const source = input.bounced ? "resend:bounced" : "resend";

  await customerWrites.updateCustomer(ctx.tx, customer.id, {
    marketingUnsubscribedAt: at,
    updatedAt: ctx.now,
    ...synced,
  });
  await logEvent(ctx, {
    customerId: customer.id,
    type: EVENT_TYPES.CONSENT_CHANGED,
    summary: input.bounced
      ? "Marketing email: unsubscribed, their address bounced"
      : "Marketing email: unsubscribed",
    channel: "resend",
    before: { marketingUnsubscribedAt: customer.marketingUnsubscribedAt },
    after: { marketingUnsubscribedAt: at },
    data: { kind: "MARKETING_EMAIL", given: false, source },
  });
};
