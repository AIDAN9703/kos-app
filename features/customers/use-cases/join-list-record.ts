import { logEvent } from "@/features/history/log";
import { hasUnsubscribed } from "@/features/marketing/domain/mailable";
import { moveOfferPicks } from "@/features/offers/queries/offers.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx } from "@/shared/lib/use-case";
import type { CustomerRow, NewCustomer } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { isListOnlyCustomer } from "../queries/list-only.reads";
import { brokerOf } from "./broker-clients";

/** What a guest's record takes over from the mailing list's record of the same person. */
type Joined = Partial<
  Pick<
    NewCustomer,
    | "phone"
    | "company"
    | "socialHandle"
    | "notes"
    | "resendContactId"
    | "marketingConsentAt"
    | "marketingConsentSource"
    | "marketingUnsubscribedAt"
  >
>;

/**
 * An address on the mailing list that nothing hangs on: no login, trip, lead
 * or message, no word about texts, and nobody's client. Unpaid checkouts the
 * team doesn't see yet count too (guestHistory).
 */
async function isOnlyAnAddress(ctx: Ctx, c: CustomerRow): Promise<boolean> {
  if (c.userId !== null || c.brokerId !== null || c.smsOptedOutAt !== null) return false;
  if (!(await isListOnlyCustomer(ctx.tx, c.id))) return false;
  const history = await customerReads.guestHistory(ctx.tx, c.id);
  return history !== null && !history.tripsOrLeads && !history.messages && !history.agreedToTexts;
}

/**
 * What they said about marketing email, on either record: an unsubscribe on
 * one stands over a yes on the other (rule 14.2), and the list's yes comes
 * along when the guest's record has no answer.
 */
function answerFor(guest: CustomerRow, listed: CustomerRow, now: Date): Joined {
  if (hasUnsubscribed(guest)) return {};
  if (hasUnsubscribed(listed)) {
    const at = listed.marketingUnsubscribedAt ?? now;
    // It has to stand over the guest record's own yes, whichever came first.
    const overtaken = guest.marketingConsentAt !== null && guest.marketingConsentAt >= at;
    return { marketingUnsubscribedAt: overtaken ? now : at };
  }
  if (guest.marketingConsentAt !== null || listed.marketingConsentAt === null) return {};
  return {
    marketingConsentAt: listed.marketingConsentAt,
    marketingConsentSource: listed.marketingConsentSource,
  };
}

/**
 * Who else has this address. "FREE": nobody. "LISTED": someone who is on the
 * mailing list and nothing more (isListOnly), locked: joinListed makes the
 * two one. "TAKEN": another guest, or the actor is a broker, who takes over
 * nobody on KOS's list; the caller does what it does for any address that is
 * someone else's. The caller holds the email's lock and the guest's row.
 */
export async function whoHasAddress(
  ctx: Ctx,
  guest: CustomerRow,
  email: string
): Promise<{ address: "FREE" | "TAKEN" } | { address: "LISTED"; listed: CustomerRow }> {
  const holder = await customerReads.findCustomerByEmail(ctx.tx, email);
  if (!holder || holder.id === guest.id) return { address: "FREE" };
  if (brokerOf(ctx.actor)) return { address: "TAKEN" };
  const listed = await customerWrites.lockCustomer(ctx.tx, holder.id);
  return (await isOnlyAnAddress(ctx, listed))
    ? { address: "LISTED", listed }
    : { address: "TAKEN" };
}

/**
 * Makes one person of a guest and the mailing list's record of them (from
 * whoHasAddress): the list's record goes, and what it knew comes back as a
 * patch for the guest's own record, which the caller writes together with the
 * email. An unsubscribe on either one stands, and an offer it was picked for
 * is the guest's. The guest's Activity keeps what the list's record said, its
 * address included.
 */
export async function joinListed(
  ctx: Ctx,
  guest: CustomerRow,
  listed: CustomerRow
): Promise<Joined> {
  const patch = answerFor(guest, listed, ctx.now);
  if (guest.phone === null && listed.phone !== null) patch.phone = listed.phone;
  if (guest.company === null && listed.company !== null) patch.company = listed.company;
  if (guest.socialHandle === null && listed.socialHandle !== null) {
    patch.socialHandle = listed.socialHandle;
  }
  if (guest.notes === null && listed.notes !== null) patch.notes = listed.notes;
  // Resend's contact for the address stays: the guest's next sync finds it there and carries on.
  if (guest.resendContactId === null && listed.resendContactId !== null) {
    patch.resendContactId = listed.resendContactId;
  }

  // The delete takes the list record's offer picks with it: an offer it was picked for is the guest's.
  await moveOfferPicks(ctx.tx, listed.id, guest.id);
  // Before the guest gets the address: it's unique. Its Activity goes with it, so the guest's says why.
  await customerWrites.deleteCustomer(ctx.tx, listed.id);
  await logEvent(ctx, {
    customerId: guest.id,
    type: EVENT_TYPES.CUSTOMER_LIST_RECORD_JOINED,
    summary: hasUnsubscribed(listed)
      ? "Joined with their record on the mailing list, unsubscribed as they were there"
      : "Joined with their record on the mailing list",
    data: {
      customerId: listed.id,
      name: listed.name,
      email: listed.email,
      source: listed.source,
      marketingConsentAt: listed.marketingConsentAt?.toISOString() ?? null,
      marketingConsentSource: listed.marketingConsentSource,
      marketingUnsubscribedAt: listed.marketingUnsubscribedAt?.toISOString() ?? null,
    },
  });
  return patch;
}

/**
 * Frees an address for a guest who is known to be its owner (they confirmed
 * it with a code, or staff took it down with their phone number): when
 * someone has it only on the mailing list, that's them, and the two become
 * one. "FREE" and "TAKEN" as in whoHasAddress.
 */
export async function joinListRecord(
  ctx: Ctx,
  guest: CustomerRow,
  email: string
): Promise<{ address: "FREE" | "TAKEN" } | { address: "JOINED"; patch: Joined }> {
  const found = await whoHasAddress(ctx, guest, email);
  if (found.address !== "LISTED") return found;
  return { address: "JOINED", patch: await joinListed(ctx, guest, found.listed) };
}
