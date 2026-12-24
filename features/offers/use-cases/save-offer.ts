import { logEvent } from "@/features/history/log";
import {
  campaignLabel,
  goesOutWithCode,
  textsGoOutWithCode,
} from "@/features/marketing/domain/campaign-words";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { teamToday } from "@/shared/domain/local-time";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { plural } from "@/shared/lib/utils/plural";
import {
  bookByDay,
  changedLockedTerms,
  dealWords,
  offerEndsAt,
  offerStartsAt,
  wasEmailed,
} from "../domain/offer-rules";
import type { OfferEmails, OfferFields, OfferRow } from "../offer.types";
import {
  countOfferUses,
  guestsToPick,
  listOfferGuests,
  offerEmails,
  offerIsOnATrip,
} from "../queries/offers.reads";
import * as offerWrites from "../queries/offers.writes";

/**
 * Making and changing offers: trip:discount, as an admin's hand discount (admins and super
 * admins). A change locks the offer's row first, as the claim does, so a guest never books on
 * terms that are changing under them. Each one is logged on whoever made it, with the offer's id
 * and code, and never with what KOS keeps.
 */

const NOT_YOURS = "Only admins can create or edit offers.";

/** Who is making the change. Always a person: no job changes offers. */
function maker(ctx: Ctx): string {
  requireActorCan(ctx.actor, { trip: ["discount"] }, NOT_YOURS);
  const { actorUserId } = actorFields(ctx.actor);
  if (!actorUserId) throw new AccessDenied(NOT_YOURS);
  return actorUserId;
}

/** One field's problem, under that field. */
const invalid = (field: keyof OfferFields, message: string): InvalidFields =>
  new InvalidFields({ [field]: [message] }, message);

/** The columns the form sets. */
type OfferColumns = Pick<
  OfferRow,
  | "name"
  | "code"
  | "percentBps"
  | "amountCents"
  | "minCharterCents"
  | "openTo"
  | "startsAt"
  | "endsAt"
  | "maxUses"
  | "showOnSite"
>;

function columnsOf(f: OfferFields): OfferColumns {
  return {
    name: f.name,
    code: f.code,
    percentBps: f.percentBps,
    amountCents: f.amountCents,
    minCharterCents: f.minCharterCents,
    openTo: f.openTo,
    startsAt: offerStartsAt(f.startsOn),
    endsAt: f.bookBy === null ? null : offerEndsAt(f.bookBy),
    maxUses: f.maxUses,
    showOnSite: f.showOnSite,
  };
}

/** What each column is called in the history. */
const COLUMN_WORDS: Record<keyof OfferColumns, string> = {
  name: "name",
  code: "code",
  percentBps: "percent",
  amountCents: "amount",
  minCharterCents: "minimum charter",
  openTo: "who can use it",
  startsAt: "start",
  endsAt: "book by",
  maxUses: "limit",
  showOnSite: "shown on the website",
};

const same = (a: unknown, b: unknown): boolean =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

/** The columns a save changes. */
function changedColumns(was: OfferColumns, next: OfferColumns): (keyof OfferColumns)[] {
  return (Object.keys(COLUMN_WORDS) as (keyof OfferColumns)[]).filter(
    (key) => !same(was[key], next[key])
  );
}

const pick = (row: OfferColumns, keys: readonly (keyof OfferColumns)[]) =>
  Object.fromEntries(keys.map((key) => [key, row[key]]));

/** A new end date ("Book by") can't be a day that has gone. */
function assertBookByAhead(ctx: Ctx, fields: OfferFields): void {
  if (fields.bookBy !== null && fields.bookBy < teamToday(ctx.now)) {
    throw invalid("bookBy", "The end date can't be in the past.");
  }
}

/**
 * The guests being added are real, and none is a broker's client, whom no code works for. One
 * picked earlier who has since become a broker's client stays: the claim refuses them.
 */
async function assertPickable(ctx: Ctx, customerIds: readonly string[]): Promise<void> {
  const found = await guestsToPick(ctx.tx, customerIds);
  if (found.length < new Set(customerIds).size) {
    throw invalid("pickedCustomerIds", "One of the selected customers no longer exists.");
  }
  const broker = found.find((c) => c.brokersClient);
  if (broker) {
    throw invalid(
      "pickedCustomerIds",
      `${broker.name} is a broker's client and can't use promo codes.`
    );
  }
}

/** Longer than Resend takes to answer a schedule: one with no broadcast by then never got one. */
const RESEND_ANSWERS_MS = 10 * 60_000;

/**
 * The scheduled campaigns with the code that haven't gone out yet, each with why the offer can't
 * stop before it does. One whose time has passed is on its way: its code can end, as any other's.
 * One whose texts are still to go holds it until they have. Nor does one Resend never confirmed hold the offer: nobody can cancel it (UNCONFIRMED_SCHEDULE).
 */
function stillToGo(ctx: Ctx, emails: OfferEmails): { at: Date; message: string }[] {
  const answered = (c: OfferEmails["campaigns"][number]) =>
    c.resendBroadcastId !== null || ctx.now.getTime() - c.updatedAt.getTime() < RESEND_ANSWERS_MS;
  return emails.campaigns.flatMap((c) => {
    const email =
      c.status === "SCHEDULED" && c.scheduledAt !== null && c.scheduledAt > ctx.now && answered(c)
        ? [{ at: c.scheduledAt, message: goesOutWithCode(c, c.scheduledAt) }]
        : [];
    // Its texts can go the day after it: the code has to work both times.
    const text =
      c.textDueAt !== null && c.textFinishedAt === null
        ? [{ at: c.textDueAt, message: textsGoOutWithCode(c, c.textDueAt) }]
        : [];
    return [...email, ...text];
  });
}

/** A new offer, on from its first day. Returns its id. */
export const createOffer: UseCase<OfferFields, { offerId: string }> = async (ctx, fields) => {
  const madeBy = maker(ctx);
  assertBookByAhead(ctx, fields);
  await assertPickable(ctx, fields.pickedCustomerIds);
  const row = columnsOf(fields);
  const offerId = await offerWrites.insertOffer(ctx.tx, {
    ...row,
    createdByUserId: madeBy,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  await offerWrites.setOfferGuests(ctx.tx, offerId, fields.pickedCustomerIds);
  await logEvent(ctx, {
    subjectUserId: madeBy,
    type: EVENT_TYPES.OFFER_CREATED,
    summary: `Offer made: ${row.code}, ${dealWords(row)} the charter`,
    after: { ...row, guests: fields.pickedCustomerIds.length },
    data: { offerId, code: row.code },
  });
  return { offerId };
};

/**
 * Changes an offer. Once any trip has it, in any stage, its LOCKED_TERMS can't change: that trip's
 * price is worked out from them again on every reprice. Nor can they once people were emailed it,
 * or a campaign with it is scheduled. Its name, days, limit, guests and place on the website
 * always can, as long as the code still works when a scheduled campaign goes out with it, and
 * except its "Book by" until then: that day is already in the email. The limit can't go under the
 * uses it already has; one that is already under them (a trip was reopened) can stay. A save that
 * changes nothing writes nothing.
 */
export const changeOffer: UseCase<{ offerId: string; fields: OfferFields }, void> = async (
  ctx,
  { offerId, fields }
) => {
  const changedBy = maker(ctx);
  const was = await offerWrites.lockOffer(ctx.tx, offerId);
  const next = columnsOf(fields);

  const emails = await offerEmails(ctx.tx, offerId);
  const toGo = stillToGo(ctx, emails);
  const locked = changedLockedTerms(was, next);
  if (locked.length > 0) {
    const instead = "so its terms can't be changed. Deactivate it and create a new offer instead.";
    const message = (await offerIsOnATrip(ctx.tx, offerId))
      ? `${was.code} has been used on a trip, ${instead}`
      : (toGo[0]?.message ??
        (wasEmailed(emails) ? `${was.code} has been emailed to customers, ${instead}` : null));
    if (message) {
      throw new InvalidFields(Object.fromEntries(locked.map((key) => [key, [message]])), message);
    }
  }
  const wasBookBy = was.endsAt === null ? null : bookByDay(was.endsAt);
  if (fields.bookBy !== wasBookBy) {
    if (toGo[0]) throw invalid("bookBy", toGo[0].message);
    assertBookByAhead(ctx, fields);
  }
  const startsAfter = toGo.find((c) => next.startsAt > c.at);
  if (startsAfter && !same(was.startsAt, next.startsAt)) {
    throw invalid("startsOn", startsAfter.message);
  }
  if (next.maxUses !== null && next.maxUses !== was.maxUses) {
    const { used } = await countOfferUses(ctx.tx, offerId);
    if (next.maxUses < used) {
      throw invalid(
        "maxUses",
        `${was.code} already has ${plural(used, "redemption")}, so the limit can't be lower than that.`
      );
    }
    if (next.maxUses === used && toGo[0]) throw invalid("maxUses", toGo[0].message);
  }

  const picked = new Set((await listOfferGuests(ctx.tx, offerId)).map((g) => g.customerId));
  await assertPickable(
    ctx,
    fields.pickedCustomerIds.filter((id) => !picked.has(id))
  );

  const changed = changedColumns(was, next);
  if (changed.length > 0) {
    await offerWrites.updateOffer(ctx.tx, offerId, { ...next, updatedAt: ctx.now });
  }
  const guests = await offerWrites.setOfferGuests(ctx.tx, offerId, fields.pickedCustomerIds);
  const guestsChanged = guests.added.length + guests.removed.length > 0;
  if (changed.length === 0 && !guestsChanged) return;
  const words = [...changed.map((key) => COLUMN_WORDS[key]), ...(guestsChanged ? ["guests"] : [])];
  await logEvent(ctx, {
    subjectUserId: changedBy,
    type: EVENT_TYPES.OFFER_CHANGED,
    summary: `Offer changed: ${next.code} (${words.join(", ")})`,
    before: pick(was, changed),
    after: pick(next, changed),
    data: {
      offerId,
      code: next.code,
      ...(guestsChanged
        ? { guestsAdded: guests.added.length, guestsTakenOff: guests.removed.length }
        : {}),
    },
  });
};

/**
 * Turns an offer off, or on again. Off stops new trips using it at once; the ones that have it
 * keep their price. Refused while a scheduled campaign is still to go out with it. On again puts
 * it back as it was, so one past its day is still over.
 */
export const turnOffer: UseCase<{ offerId: string; on: boolean }, void> = async (ctx, input) => {
  const turnedBy = maker(ctx);
  const was = await offerWrites.lockOffer(ctx.tx, input.offerId);
  const wasOn = was.turnedOffAt === null;
  if (wasOn === input.on) return;
  if (!input.on) {
    const [next] = stillToGo(ctx, await offerEmails(ctx.tx, was.id));
    if (next) throw new ConflictError(next.message);
  }
  await offerWrites.updateOffer(ctx.tx, was.id, {
    turnedOffAt: input.on ? null : ctx.now,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    subjectUserId: turnedBy,
    type: EVENT_TYPES.OFFER_CHANGED,
    summary: `Offer turned ${input.on ? "on" : "off"}: ${was.code}`,
    before: { on: wasOn },
    after: { on: input.on },
    data: { offerId: was.id, code: was.code },
  });
};

/**
 * Deletes an offer that is on no trip and in no marketing email. One that is on a trip, even a lost
 * one, or in a campaign, even a draft, is turned off instead.
 */
export const deleteOffer: UseCase<{ offerId: string }, void> = async (ctx, input) => {
  const deletedBy = maker(ctx);
  const was = await offerWrites.lockOffer(ctx.tx, input.offerId);
  if (await offerIsOnATrip(ctx.tx, was.id)) {
    throw new ConflictError(
      `${was.code} has been used on a trip and can't be deleted. Deactivate it instead.`
    );
  }
  const emails = await offerEmails(ctx.tx, was.id);
  const [next] = stillToGo(ctx, emails);
  if (next) throw new ConflictError(next.message);
  if (emails.campaigns.length > 0) {
    throw new ConflictError(
      `${was.code} is in the campaign “${campaignLabel(emails.campaigns[0])}” and can't be deleted. Deactivate it instead.`
    );
  }
  if (emails.welcomeSent) {
    throw new ConflictError(
      `${was.code} has been emailed to customers and can't be deleted. Deactivate it instead.`
    );
  }
  if (emails.welcome) {
    throw new ConflictError(
      `${was.code} is in the welcome email and can't be deleted. Remove it from that email first.`
    );
  }
  await offerWrites.deleteOffer(ctx.tx, was.id);
  await logEvent(ctx, {
    subjectUserId: deletedBy,
    type: EVENT_TYPES.OFFER_CHANGED,
    summary: `Offer deleted: ${was.code}, ${dealWords(was)} the charter`,
    before: pick(was, Object.keys(COLUMN_WORDS) as (keyof OfferColumns)[]),
    data: { offerId: was.id, code: was.code },
  });
};
