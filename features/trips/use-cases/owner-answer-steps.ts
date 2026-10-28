import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { addBlock } from "@/features/availability/use-cases/add-block";
import { holdTripDates } from "@/features/availability/use-cases/hold-trip-dates";
import { releaseTripDates } from "@/features/availability/use-cases/release-trip-dates";
import { getCaptainSheet } from "@/features/crew/queries/captain-sheet.reads";
import { sendCaptainNotice } from "@/features/crew/use-cases/captain-notices.flow";
import { sendMessage, type OutgoingMessage } from "@/features/messaging/send";
import { ownerShortName } from "@/features/owner-accounts/domain/owner-name";
import { ownerRecipients } from "@/features/owner-accounts/queries/owner-recipients.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { OwnerAnswerVia, OwnerDeclineReason, StaffAnswerVia, TripStage } from "@/shared/domain/values";
import { SlotTakenError } from "@/shared/lib/errors";
import { trySavepoint, type Ctx } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { NO_OWNER_ANSWER, staffOwnerYes } from "../domain/confirmation";
import {
  ANSWER_VIA_WORDS,
  answerByWords,
  declineBlockKind,
  DECLINE_REASON_LABELS,
  DECLINE_REASON_STAFF,
  needsOwnerYes,
  ownerAskMode,
  ownerTextAllowed,
  planOwnerAsk,
  textWhen,
} from "../domain/owner-ask";
import { ownerAnswerUrl, ownerCharterUrl, ownerLinkSeed } from "../owner-link";
import { ownerKeys, ownerMessages } from "../owner-messages";
import {
  getOwnerAskFact,
  getTripOwnerAskFacts,
  type OwnerAskFacts,
} from "../queries/owner-asks.reads";
import { updateTripBoat } from "../queries/trip-boats.writes";
import { getUserName } from "../queries/trips.reads";
import type { TripBoatRow, TripRow } from "../trip.types";
import {
  adminTripUrl,
  cancelCheckouts,
  confirmIfReady,
  emailData,
  moneyNow,
  moveStage,
  queueGuestMessage,
  queueTeamAlert,
  tripEvent,
} from "./trip-helpers";

/**
 * Owner confirmation's steps (PORTALS 7), shared by the use cases that ask,
 * answer, book, change and cancel. Not in the barrel: doors call the use
 * cases. Every message goes after commit, through sendMessage.
 */

const BOOKED: readonly TripStage[] = ["RESERVED", "CONFIRMED"];
const HOUR_MS = 3_600_000;

/** Sends a batch of messages in order (sendMessage never throws). */
export async function sendAll(messages: readonly OutgoingMessage[]): Promise<void> {
  for (const m of messages) await sendMessage(m);
}

function queueSends(ctx: Ctx, messages: OutgoingMessage[]): void {
  if (messages.length > 0) ctx.after(() => sendAll(messages));
}

/** "Bayview", or "KOS fleet". */
const ownerOf = (f: OwnerAskFacts) => ownerShortName(f.ownerName, f.ownerIsHouse);

/** The answer link for this trip boat as it is now, or its portal page when no ask went out. */
function linkFor(f: OwnerAskFacts, askedAt: Date | null): string {
  const seed = ownerLinkSeed({
    id: f.tripBoatId,
    boatId: f.boatId,
    ownerAccountId: f.ownerAccountId,
    ownerAskedAt: askedAt,
  });
  return seed ? ownerAnswerUrl(seed) : ownerCharterUrl(f.tripBoatId);
}

export type AskResult = "ASKED" | "CALL";

/**
 * Asks one boat's owner now (7.2–7.5): the deadline and the hold from
 * planOwnerAsk, a fresh owner_asked_at (older links stop working), any
 * earlier answer cleared, the ask on the timeline, then after commit the
 * email to each recipient and, unless it's quiet hours, the text (the tick
 * sends a held text at 8 AM). A short-notice ask alerts staff with the
 * owner's phone. Under 3 hours to the start nothing goes by link: staff are
 * told to call. `holdDates`: a Requested trip, whose date the ask holds.
 */
export async function askOwnerNow(
  ctx: Ctx,
  f: OwnerAskFacts,
  o: { holdDates: boolean; changed: string | null }
): Promise<AskResult> {
  const policy = await getPolicy(ctx.tx);
  const plan = planOwnerAsk({
    now: ctx.now,
    startsAt: f.startsAt,
    timezone: f.timezone,
    baseHours: policy.ownerAnswerHours,
  });
  const owner = ownerOf(f);
  const ref = formatTripRef(f.tripNumber);
  const when = textWhen(f.startsAt, f.endsAt, f.timezone);
  if (plan.kind === "CALL") {
    await updateTripBoat(ctx.tx, f.tripBoatId, {
      ...NO_OWNER_ANSWER,
      ownerAskedAt: null,
      ownerAnswerDueAt: null,
    });
    await tripEvent(ctx, f.tripId, {
      tripBoatId: f.tripBoatId,
      type: EVENT_TYPES.OWNER_ASKED,
      summary: `Under 3 hours to the start: call ${owner} for their OK`,
      data: { call: true, changed: o.changed },
    });
    queueTeamAlert(ctx, {
      kind: "owner_call",
      subject: `${ref}: call ${owner} now`,
      heading: `Call ${owner} now`,
      lines: [
        { label: "Trip", value: ref },
        { label: "Boat", value: f.boatName },
        { label: "When", value: when },
        { label: "Phone", value: f.ownerPhone },
      ],
      note: "The trip starts in under 3 hours, so no link was sent. Call the owner, then answer for them.",
      link: adminTripUrl(f.tripId),
      tripId: f.tripId,
      dedupeKey: ownerKeys.call(f.tripBoatId, f.startsAt),
    });
    return "CALL";
  }

  await updateTripBoat(ctx.tx, f.tripBoatId, {
    ...NO_OWNER_ANSWER,
    ownerAskedAt: ctx.now,
    ownerAnswerDueAt: plan.dueAt,
  });
  if (o.holdDates) {
    await holdTripDates(ctx, {
      tripId: f.tripId,
      kind: "QUOTE_HOLD",
      expiresAt: plan.holdUntil,
      imports: "skip",
    });
  }
  const recipients = await ownerRecipients(ctx.tx, f.ownerAccountId);
  const textNow = ownerTextAllowed(ctx.now, f.timezone, plan.urgent);
  const channels = [
    recipients.emails.length > 0 ? "email" : null,
    recipients.textTo ? "text" : null,
  ].filter(Boolean);
  const answerBy = answerByWords(plan.dueAt, f.timezone);
  await tripEvent(ctx, f.tripId, {
    tripBoatId: f.tripBoatId,
    type: EVENT_TYPES.OWNER_ASKED,
    summary:
      (channels.length > 0
        ? `Asked ${owner} by ${channels.join(" and ")} · answer by ${answerBy}`
        : `${owner} has no email or phone to ask: call them · answer by ${answerBy}`) +
      (plan.urgent ? " · short notice" : "") +
      (recipients.textTo && !textNow ? " · the text goes at 8 AM" : ""),
    data: {
      askedAt: ctx.now.toISOString(),
      dueAt: plan.dueAt.toISOString(),
      holdUntil: plan.holdUntil.toISOString(),
      urgent: plan.urgent,
      changed: o.changed,
      channels,
    },
  });
  const changed = o.changed;
  queueSends(
    ctx,
    ownerMessages({
      facts: f,
      recipients,
      template: "owner.confirm_request",
      dedupeKey: ownerKeys.ask(f.tripBoatId, ctx.now),
      url: linkFor(f, ctx.now),
      data: (charter) => ({ charter, answerBy, changed }),
      text: textNow,
    })
  );
  if (plan.urgent || channels.length === 0) {
    queueTeamAlert(ctx, {
      kind: "owner_short_notice",
      subject: `Short notice: call ${owner}, ${ref} starts ${formatTimeOnly(f)}`,
      heading: `Short notice: call ${owner}`,
      lines: [
        { label: "Trip", value: ref },
        { label: "Boat", value: f.boatName },
        { label: "When", value: when },
        { label: "Answer by", value: answerBy },
        { label: "Phone", value: f.ownerPhone },
      ],
      note:
        channels.length === 0
          ? "The owner has no email or phone on file, so nobody was asked. Call them, then answer for them."
          : "The owner was asked by email and text at once. Call them if the answer doesn't come.",
      link: adminTripUrl(f.tripId),
      tripId: f.tripId,
      dedupeKey: ownerKeys.shortNotice(f.tripBoatId, ctx.now),
    });
  }
  return "ASKED";
}

/** "10 AM" on the boat's clock. */
function formatTimeOnly(f: OwnerAskFacts): string {
  return textWhen(f.startsAt, f.endsAt, f.timezone).split(", ")[1]?.split("–")[0] ?? "";
}

/**
 * "I already have the owner's OK" (7.2.2): staff record the yes they got by
 * phone or text, with no ask. The note is optional (0091).
 */
export async function recordStaffYes(
  ctx: Ctx,
  f: OwnerAskFacts,
  o: { userId: string; via: StaffAnswerVia; note?: string | null }
): Promise<void> {
  const yes = staffOwnerYes({ at: ctx.now, userId: o.userId, via: o.via, note: o.note });
  const note = yes.ownerConfirmationNote;
  await updateTripBoat(ctx.tx, f.tripBoatId, yes);
  await tripEvent(ctx, f.tripId, {
    tripBoatId: f.tripBoatId,
    type: EVENT_TYPES.OWNER_CONFIRMED,
    summary: f.ownerConfirmedAt ? "Owner's OK recorded again" : "Owner's OK recorded",
    content: note,
    before: { ownerConfirmedAt: f.ownerConfirmedAt, via: f.ownerAnsweredVia },
    after: { ownerConfirmedAt: ctx.now, via: o.via, note },
  });
}

/** Who answered, as the event and the outcome name them. */
export interface Answerer {
  via: Exclude<OwnerAnswerVia, "AUTO">;
  /** The staff member or the signed-in owner; null for the link. */
  userId: string | null;
  note?: string | null;
}

export type AnswerOutcome =
  | { outcome: "YES"; quoteSent: boolean; tripConfirmed: boolean }
  | { outcome: "NO"; blocked: boolean }
  /** A late yes whose date was taken in the meantime (7.8.4): nothing recorded. */
  | { outcome: "DATE_TAKEN" }
  /** The same answer is already in: who gave it and when (9.11, "Ana at KOS recorded your yes"). */
  | {
      outcome: "ALREADY";
      answer: "YES" | "NO";
      via: OwnerAnswerVia | null;
      at: Date | null;
      byName: string | null;
    }
  /** The trip closed, the boat left it, or it has started. */
  | { outcome: "CLOSED" };

/** The same answer, already recorded: what the answer page says instead. */
export async function alreadyAnswered(
  ctx: Ctx,
  boat: TripBoatRow,
  answer: "YES" | "NO"
): Promise<AnswerOutcome | null> {
  const at = answer === "YES" ? boat.ownerConfirmedAt : boat.ownerDeclinedAt;
  if (!at) return null;
  return {
    outcome: "ALREADY",
    answer,
    via: boat.ownerAnsweredVia,
    at,
    byName: boat.ownerConfirmedByUserId
      ? await getUserName(ctx.tx, boat.ownerConfirmedByUserId)
      : null,
  };
}

/**
 * A yes (7.6), from any answer path. On a Requested trip that was asked, the
 * date is taken again first: a late yes after the hold lapsed still goes
 * through while the date is free (7.8.4); taken, nothing is recorded, the
 * timeline says so and staff are alerted. Then the yes, and once every boat
 * that asks has one, the quote goes to the guest on its own (quoteTrip,
 * auto). A quote that can't go (no owner pay, not priced) alerts staff. On a
 * booked trip the yes may confirm it (confirmIfReady). An answer staff
 * recorded is mailed to the owner.
 */
export async function recordYes(
  ctx: Ctx,
  trip: TripRow,
  boat: TripBoatRow,
  who: Answerer,
  sendQuote: (ctx: Ctx, tripId: string) => Promise<unknown>
): Promise<AnswerOutcome> {
  const f = (await getOwnerAskFact(ctx.tx, boat.id))!;
  const owner = ownerOf(f);
  const ref = formatTripRef(f.tripNumber);
  const asked = boat.ownerAskedAt !== null && boat.ownerAnswerDueAt !== null;
  const ownerFirst = trip.stage === "REQUESTED" && asked;
  if (ownerFirst) {
    const policy = await getPolicy(ctx.tx);
    const expiresAt = new Date(
      Math.min(ctx.now.getTime() + policy.quoteHoldHours * HOUR_MS, f.startsAt.getTime())
    );
    const held = await trySavepoint(ctx, (sp) =>
      holdTripDates(sp, { tripId: trip.id, kind: "QUOTE_HOLD", expiresAt, imports: "skip" })
    );
    if (!held.ok) {
      if (!(held.error instanceof SlotTakenError)) throw held.error;
      await tripEvent(ctx, trip.id, {
        tripBoatId: boat.id,
        type: EVENT_TYPES.OWNER_DATE_TAKEN,
        summary: `${owner} said yes ${ANSWER_VIA_WORDS[who.via]}, but the date was taken in the meantime`,
        data: { via: who.via, conflicts: held.error.conflicts.map((c) => ({ ...c })) },
      });
      queueTeamAlert(ctx, {
        kind: "owner_date_taken",
        subject: `${ref}: ${owner} said yes, but the date was taken`,
        heading: `${owner} said yes too late`,
        lines: [
          { label: "Trip", value: ref },
          { label: "Boat", value: f.boatName },
          { label: "When", value: textWhen(f.startsAt, f.endsAt, f.timezone) },
        ],
        note: "Another booking took the date after the hold ran out. Offer another boat or time.",
        link: adminTripUrl(trip.id),
        tripId: trip.id,
        dedupeKey: ownerKeys.dateTaken(boat.id, ctx.now),
      });
      return { outcome: "DATE_TAKEN" };
    }
  }

  const yes = staffOwnerYes({ at: ctx.now, userId: who.userId, via: who.via, note: who.note });
  const note = yes.ownerConfirmationNote;
  await updateTripBoat(ctx.tx, boat.id, yes);
  const staffVia = who.via === "PHONE" || who.via === "TEXT" ? who.via : null;
  const byStaff = staffVia !== null;
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    type: EVENT_TYPES.OWNER_CONFIRMED,
    summary: byStaff
      ? `${boat.ownerConfirmedAt ? "Owner's OK recorded again" : "Owner's OK recorded"} ${ANSWER_VIA_WORDS[who.via]}`
      : `${owner} said yes ${ANSWER_VIA_WORDS[who.via]}`,
    content: note,
    before: { ownerConfirmedAt: boat.ownerConfirmedAt, via: boat.ownerAnsweredVia, note: boat.ownerConfirmationNote },
    after: { ownerConfirmedAt: ctx.now, via: who.via, note },
  });

  let quoteSent = false;
  if (ownerFirst) {
    const others = (await getTripOwnerAskFacts(ctx.tx, trip.id)).filter(
      (b) => b.tripBoatId !== boat.id && needsOwnerYes(b)
    );
    if (others.length === 0) {
      const sent = await trySavepoint(ctx, (sp) => sendQuote(sp, trip.id));
      quoteSent = sent.ok;
      if (!sent.ok) {
        queueTeamAlert(ctx, {
          kind: "owner_yes_no_quote",
          subject: `${ref}: ${owner} said yes. Send the quote`,
          heading: `${owner} said yes, but the quote couldn't go`,
          lines: [
            { label: "Trip", value: ref },
            { label: "Why", value: sent.error instanceof Error ? sent.error.message : "Unknown" },
          ],
          note: "Fix what's missing on the trip, then send the quote.",
          link: adminTripUrl(trip.id),
          tripId: trip.id,
          dedupeKey: ownerKeys.yesNoQuote(boat.id, ctx.now),
        });
      }
    }
  }
  const tripConfirmed = await confirmIfReady(ctx, trip.id);
  if (staffVia) {
    await tellAnswerRecorded(ctx, f, { answer: "YES", via: staffVia, userId: who.userId, reason: null });
  }
  return { outcome: "YES", quoteSent, tripConfirmed };
}

/**
 * A no (7.7), from any answer path. The reason is kept; the boat's hold is
 * released (a booked trip keeps its dates: it never cancels itself, 7.11);
 * for the first three reasons the slot is blocked on the owner's calendar
 * unless they untick it; a Confirmed trip goes back to Reserved. Staff get a
 * row and an email; a website request's guest gets guest.request_declined.
 */
export async function recordNo(
  ctx: Ctx,
  trip: TripRow,
  boat: TripBoatRow,
  who: Answerer,
  o: { reason: OwnerDeclineReason; blockDates?: boolean }
): Promise<AnswerOutcome> {
  const f = (await getOwnerAskFact(ctx.tx, boat.id))!;
  const owner = ownerOf(f);
  const ref = formatTripRef(f.tripNumber);
  const booked = BOOKED.includes(trip.stage);
  const note = who.note?.trim() || null;
  await updateTripBoat(ctx.tx, boat.id, {
    ownerConfirmedAt: null,
    ownerConfirmedByUserId: who.userId,
    ownerConfirmationNote: note,
    ownerDeclinedAt: ctx.now,
    ownerDeclineReason: o.reason,
    ownerAnsweredVia: who.via,
  });
  const { money } = await moneyNow(ctx, trip.id);
  let blocked = false;
  if (!booked) {
    await releaseTripDates(ctx, { tripId: trip.id, tripBoatIds: [boat.id] });
    await cancelCheckouts(ctx, trip);
    const kind = declineBlockKind(o.reason);
    if (kind && (o.blockDates ?? true)) {
      const block = await trySavepoint(ctx, (sp) =>
        addBlock(sp, {
          boatId: f.boatId,
          kind,
          startsAt: f.startsAt,
          endsAt: f.endsAt,
          note: `${ref}: ${DECLINE_REASON_LABELS[o.reason]}`,
        })
      );
      blocked = block.ok;
    }
  } else if (trip.stage === "CONFIRMED") {
    await moveStage(ctx, trip, "RESERVED", {
      receivedCents: money.receivedCents,
      summary: `Back to Reserved: ${owner} can't do it`,
    });
  }
  const why = DECLINE_REASON_STAFF[o.reason];
  const day = textWhen(f.startsAt, f.endsAt, f.timezone).split(",")[0];
  await tripEvent(ctx, trip.id, {
    tripBoatId: boat.id,
    type: EVENT_TYPES.OWNER_DECLINED,
    summary: `${owner} can't do it: ${why} (${ANSWER_VIA_WORDS[who.via]})${blocked ? " · dates blocked on their calendar" : ""}`,
    content: note,
    before: { ownerConfirmedAt: boat.ownerConfirmedAt, via: boat.ownerAnsweredVia },
    after: { ownerDeclinedAt: ctx.now, reason: o.reason, via: who.via, blocked },
  });
  queueTeamAlert(ctx, {
    kind: "owner_declined",
    subject:
      `${owner} can't do ${ref} · ${day} · ${why}` +
      (booked ? ` · paid ${formatCents(money.paidCents)}` : ""),
    heading: `${owner} can't do it`,
    lines: [
      { label: "Trip", value: ref },
      { label: "Boat", value: f.boatName },
      { label: "When", value: textWhen(f.startsAt, f.endsAt, f.timezone) },
      { label: "Why", value: why },
    ],
    note: booked
      ? "The trip isn't cancelled. Offer another boat, or cancel and refund."
      : o.reason === "PRICE"
        ? "Change the owner pay and ask again, or offer another boat."
        : "Offer another boat, or mark the trip lost.",
    link: adminTripUrl(trip.id),
    tripId: trip.id,
    dedupeKey: ownerKeys.declined(boat.id, ctx.now),
  });
  if (!booked && trip.stage === "REQUESTED" && trip.bookedVia === "REQUEST") {
    const data = await emailData(ctx, trip.id);
    queueGuestMessage(ctx, {
      template: "guest.request_declined",
      data: { trip: data, boatName: f.boatName, day: day.replace(/^\w+ /, "") },
      dedupeKey: `request_declined:${boat.id}:${ctx.now.toISOString()}`,
      trip: data,
      customerId: trip.customerId,
      sms: true,
    });
  }
  if (who.via === "PHONE" || who.via === "TEXT") {
    await tellAnswerRecorded(ctx, f, {
      answer: "NO",
      via: who.via,
      userId: who.userId,
      reason: DECLINE_REASON_LABELS[o.reason],
    });
  }
  return { outcome: "NO", blocked };
}

/** owner.answer_recorded: staff answered for the owner, so the owner hears what was recorded. */
async function tellAnswerRecorded(
  ctx: Ctx,
  f: OwnerAskFacts,
  o: { answer: "YES" | "NO"; via: "PHONE" | "TEXT"; userId: string | null; reason: string | null }
): Promise<void> {
  if (f.ownerIsHouse) return;
  const recordedBy = o.userId ? await getUserName(ctx.tx, o.userId) : null;
  const first = recordedBy?.trim().split(/\s+/)[0] ?? null;
  queueSends(
    ctx,
    ownerMessages({
      facts: f,
      recipients: await ownerRecipients(ctx.tx, f.ownerAccountId),
      template: "owner.answer_recorded",
      dedupeKey: ownerKeys.recorded(f.tripBoatId, ctx.now),
      url: ownerCharterUrl(f.tripBoatId),
      data: (charter) => ({ charter, answer: o.answer, via: o.via, recordedBy: first, reason: o.reason }),
      text: false,
    })
  );
}

/**
 * The OK recorded on its own (7.1): a KOS fleet or pre-approved boat on a
 * booked trip. A pre-approved owner is told (owner.new_booking with "Can't
 * do it", or owner.trip_changed after a change), so owner_asked_at is set to
 * seed their link. KOS fleet is told nothing.
 */
async function autoOk(ctx: Ctx, f: OwnerAskFacts, changed: string | null): Promise<void> {
  const told = f.ownerIsHouse ? null : ctx.now;
  await updateTripBoat(ctx.tx, f.tripBoatId, {
    ownerConfirmedAt: ctx.now,
    ownerConfirmedByUserId: null,
    ownerConfirmationNote: null,
    ownerDeclinedAt: null,
    ownerDeclineReason: null,
    ownerAnsweredVia: "AUTO",
    ownerAskedAt: told,
    ownerAnswerDueAt: null,
  });
  await tripEvent(ctx, f.tripId, {
    tripBoatId: f.tripBoatId,
    type: EVENT_TYPES.OWNER_CONFIRMED,
    summary: f.ownerIsHouse ? "KOS fleet: no OK needed" : `${ownerOf(f)} is pre-approved: OK recorded`,
    after: { ownerConfirmedAt: ctx.now, via: "AUTO" },
  });
  if (told) {
    const recipients = await ownerRecipients(ctx.tx, f.ownerAccountId);
    const url = linkFor(f, told);
    queueSends(
      ctx,
      changed
        ? ownerMessages({
            facts: f,
            recipients,
            template: "owner.trip_changed",
            dedupeKey: ownerKeys.changed(f.tripBoatId, ctx.now),
            url,
            data: (charter) => ({ charter, changed }),
            text: false,
          })
        : ownerMessages({
            facts: f,
            recipients,
            template: "owner.new_booking",
            dedupeKey: ownerKeys.newBooking(f.tripBoatId, f.ownerAccountId),
            url,
            data: (charter) => ({ charter, canDecline: true }),
            text: false,
          })
    );
  }
}

/**
 * The trip was just Reserved (7.11, 10.1 row 15): KOS fleet and pre-approved
 * boats get their OK on their own, and every owner whose boat said yes hears
 * it's booked (owner.new_booking). Call it before confirmIfReady.
 */
export async function onTripReserved(ctx: Ctx, tripId: string): Promise<void> {
  for (const f of await getTripOwnerAskFacts(ctx.tx, tripId)) {
    if (f.ownerConfirmedAt === null) {
      if (ownerAskMode(f) === "AUTO") await autoOk(ctx, f, null);
      continue;
    }
    if (f.ownerIsHouse) continue;
    const recipients = await ownerRecipients(ctx.tx, f.ownerAccountId);
    queueSends(
      ctx,
      ownerMessages({
        facts: f,
        recipients,
        template: "owner.new_booking",
        dedupeKey: ownerKeys.newBooking(f.tripBoatId, f.ownerAccountId),
        url: linkFor(f, f.ownerAskedAt),
        data: (charter) => ({ charter, canDecline: f.ownerAnsweredVia === "AUTO" }),
        text: false,
      })
    );
  }
}

/** One boat that changed on an open trip, with the OK already cleared. */
export interface ChangedBoat {
  tripBoatId: string;
  /** "was Sat Nov 7, 10 AM–2 PM, now …" for a new time; null for a new boat or owner pay. */
  changed: string | null;
  /** The boat had been asked before the change (an ask was out or answered). */
  wasAsked: boolean;
}

/**
 * After a boat is added, swapped, moved or its owner pay changes (7.2.3,
 * 10.1 row 16), the owner is asked again, or the OK recorded on its own:
 * - KOS fleet and pre-approved boats on a booked trip: AUTO again, and a
 *   pre-approved owner is told (owner.trip_changed, or owner.new_booking for
 *   a boat new to the trip)
 * - Ask boats on a Quoted or booked trip: asked again (the trip stays where it is)
 * - Ask boats on a Requested trip: asked again only while the trip's owners
 *   are being asked (Ask {owner} and send, or a website request)
 * Otherwise the ask is cleared, so no older link answers for the new slot.
 */
export async function askAfterChange(ctx: Ctx, tripId: string, changes: ChangedBoat[]): Promise<void> {
  if (changes.length === 0) return;
  const all = await getTripOwnerAskFacts(ctx.tx, tripId);
  const asking = all.some((b) => b.ownerAnswerDueAt !== null && b.ownerConfirmedAt === null);
  for (const c of changes) {
    const f = all.find((b) => b.tripBoatId === c.tripBoatId);
    if (!f || !["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED"].includes(f.stage)) continue;
    const booked = BOOKED.includes(f.stage);
    if (ownerAskMode(f) === "AUTO") {
      if (booked) await autoOk(ctx, f, c.changed);
      else await updateTripBoat(ctx.tx, f.tripBoatId, { ownerAskedAt: null, ownerAnswerDueAt: null });
      continue;
    }
    if (f.stage !== "REQUESTED" || c.wasAsked || asking) {
      await askOwnerNow(ctx, f, { holdDates: f.stage === "REQUESTED", changed: c.changed });
    } else {
      await updateTripBoat(ctx.tx, f.tripBoatId, { ownerAskedAt: null, ownerAnswerDueAt: null });
    }
  }
}

/**
 * The boat is off for its owner (10.1 row 17): the trip was cancelled or
 * lost, or the boat dropped or swapped away. Told only when they knew of it:
 * they were asked or told, or said yes. `facts` is read before the change.
 */
export async function tellOwnerOff(
  ctx: Ctx,
  f: OwnerAskFacts,
  o: { dropped: boolean; booked: boolean }
): Promise<void> {
  if (f.ownerIsHouse || (f.ownerAskedAt === null && f.ownerConfirmedAt === null)) return;
  // A no needs no notice, and a charter already started or past is no news.
  if (f.ownerDeclinedAt !== null || f.startsAt.getTime() <= ctx.now.getTime()) return;
  await tripEvent(ctx, f.tripId, {
    tripBoatId: f.tripBoatId,
    type: EVENT_TYPES.OWNER_TOLD,
    summary: `${ownerOf(f)} told the ${o.dropped ? "boat is off the trip" : "trip is off"}`,
    data: { dropped: o.dropped, booked: o.booked },
  });
  queueSends(
    ctx,
    ownerMessages({
      facts: f,
      recipients: await ownerRecipients(ctx.tx, f.ownerAccountId),
      template: "owner.trip_cancelled",
      dedupeKey: ownerKeys.cancelled(f.tripBoatId, f.ownerAccountId),
      url: ownerCharterUrl(f.tripBoatId),
      data: (charter) => ({ charter, dropped: o.dropped, booked: o.booked }),
      text: false,
    })
  );
}

/**
 * The captain of this trip boat is off it (wave 2's leftover): the trip was
 * cancelled, or the boat dropped or swapped away. Read now, sent after commit.
 */
export async function tellCaptainOff(
  ctx: Ctx,
  tripBoatId: string,
  why: "CANCELLED" | "TAKEN_OFF"
): Promise<void> {
  const facts = await getCaptainSheet(ctx.tx, tripBoatId);
  if (!facts?.captain) return;
  const captained = { ...facts, captain: facts.captain };
  const key = `captain_off:${tripBoatId}:${facts.captain.userId}:${ctx.now.toISOString()}`;
  ctx.after(() => sendCaptainNotice(captained, { template: "captain.trip_cancelled", why }, key));
}
