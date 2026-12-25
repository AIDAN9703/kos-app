import {
  importClashKey,
  listFlaggedImportClashes,
  type ImportClash,
} from "@/features/availability/queries/imported-events.reads";
import { revertCheckoutHold } from "@/features/availability/use-cases/revert-checkout-hold";
import { syncTripCommission } from "@/features/commissions/use-cases/sync-trip-commission";
import { logEvent, type EventInput } from "@/features/history/log";
import { alertTeam, type TeamAlert } from "@/features/messaging/alerts";
import { sendMessage } from "@/features/messaging/send";
import type { TemplateData, TemplateName } from "@/features/messaging/templates";
import { cancelOpenCheckouts } from "@/features/payments/queries/payments.writes";
import { expireCheckoutSessionsFlow } from "@/features/payments/use-cases/expire-checkout-sessions.flow";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { DEFAULT_TIMEZONE, localDate, type LocalDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { TripStage } from "@/shared/domain/values";
import { actorCan, actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import type { PermissionRequest } from "@/shared/lib/auth/permissions";
import { AccessDenied, StageError, type RuleViolation } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { tripMoney, type TripMoney, type TripMoneyFacts } from "@/shared/money";
import { confirmationGaps, readyToConfirm } from "../domain/confirmation";
import { assertMove, isDraftStage } from "../domain/stages";
import { adminTripUrl } from "../domain/trip-links";
import { loadOneTripMoneyFacts } from "../queries/trip-money.reads";
import { getTripBoat, getTripBoats } from "../queries/trip-boats.reads";
import { lockTripBoats } from "../queries/trip-boats.writes";
import { getTripEmailData } from "../queries/trip-views.reads";
import { getTripTimezone } from "../queries/trips.reads";
import { lockTrip, updateTrip } from "../queries/trips.writes";
import { captainClashesOnTrip, type CaptainClash } from "./captain-checks";
import type { TripEmailData } from "../trip-email.types";
import { STAGE_LABELS } from "../trip-presentation";
import type { TripBoatRow, TripRow } from "../trip.types";

/**
 * What the trip use cases share: who is acting, the trip's money today, the
 * one way a stage moves, and the after-commit messages. Not in the barrel:
 * doors call the use cases, never these.
 */

/** The acting user, or null for Stripe, cron and the system. */
export function actorUserId(ctx: Ctx): string | null {
  return actorFields(ctx.actor).actorUserId;
}

/** A staff member's own action: their user id. Anyone else is refused (403). */
export function requireStaff(ctx: Ctx, request?: PermissionRequest): string {
  if (ctx.actor.kind !== "STAFF") throw new AccessDenied("Only staff can do that.", 403);
  if (request) requireActorCan(ctx.actor, request);
  return ctx.actor.userId;
}

/** Staff with this permission, or the cron and the system (actorCan lets them through). */
export function requireStaffOrSystem(ctx: Ctx, request: PermissionRequest): void {
  if (ctx.actor.kind === "GUEST" || ctx.actor.kind === "OWNER") {
    throw new AccessDenied("Only staff can do that.", 403);
  }
  requireActorCan(ctx.actor, request);
}

/**
 * A change to the trip itself (its details, boats, price or notes) by
 * someone who may make it at this stage: the team (trip:edit) and the system
 * any time, a broker (trip:draft) only until it's booked. Whose trip it is,
 * the door checked.
 */
export function assertMayChangeTrip(ctx: Ctx, trip: Pick<TripRow, "stage">): void {
  if (isDraftStage(trip.stage) || actorCan(ctx.actor, { trip: ["edit"] })) return;
  throw new AccessDenied("Only the KOS team can change a trip once it's booked.", 403);
}

export function tripRef(trip: Pick<TripRow, "number">): string {
  return formatTripRef(trip.number);
}

/** A hidden Instant Book trip is still in checkout: no one but the checkout touches it. */
export function assertVisible(trip: TripRow): void {
  if (trip.hiddenUntilPaid) {
    throw new StageError(trip.stage, trip.stage, `${tripRef(trip)} is still in checkout.`);
  }
}

/** Requested, Quoted, Reserved or Confirmed; a closed or completed trip can't change this way. */
export function assertOpenTrip(trip: TripRow): void {
  assertVisible(trip);
  if (trip.stage === "LOST") {
    throw new StageError(trip.stage, trip.stage, `${tripRef(trip)} is Lost: reopen it first.`);
  }
  if (trip.stage === "COMPLETED" || trip.stage === "CANCELLED") {
    throw new StageError(
      trip.stage,
      trip.stage,
      `${tripRef(trip)} is ${STAGE_LABELS[trip.stage]}: it can't change.`
    );
  }
}

/**
 * A trip boat's trip, locked in the lock order (2.4): the trip, then its boats
 * in id order. The boat is read first without a lock, only to find its trip.
 */
export async function lockTripOfBoat(
  ctx: Ctx,
  tripBoatId: string
): Promise<{ trip: TripRow; boats: TripBoatRow[]; boat: TripBoatRow }> {
  const found = await getTripBoat(ctx.tx, tripBoatId);
  if (!found) throw new AccessDenied("That boat isn't on a trip.", 404);
  const trip = await lockTrip(ctx.tx, found.tripId);
  const boats = await lockTripBoats(ctx.tx, trip.id);
  const boat = boats.find((b) => b.id === tripBoatId);
  if (!boat) throw new AccessDenied("That boat isn't on a trip.", 404);
  return { trip, boats, boat };
}

/** A dropped boat can't be changed. */
export function assertOnTrip(trip: TripRow, boat: TripBoatRow): void {
  if (boat.removedAt !== null) {
    throw new StageError(trip.stage, trip.stage, "That boat was dropped from the trip.");
  }
}

export interface MoneyNow {
  facts: TripMoneyFacts;
  money: TripMoney;
  timezone: string;
  /** The region-local date the money is worked out on. */
  today: LocalDate;
}

/**
 * The trip's money facts and figures, read inside the transaction (so they
 * see its writes), as of `asOf` (default ctx.now) in the trip's time zone.
 */
export async function moneyNow(ctx: Ctx, tripId: string, asOf: Date = ctx.now): Promise<MoneyNow> {
  const facts = await loadOneTripMoneyFacts(ctx.tx, tripId);
  if (!facts) throw new AccessDenied("That trip doesn't exist.", 404);
  const timezone = (await getTripTimezone(ctx.tx, tripId)) ?? DEFAULT_TIMEZONE;
  const today = localDate(asOf, timezone);
  return { facts, money: tripMoney(facts, today), timezone, today };
}

/**
 * The one way a trip's stage moves: the domain rule (assertMove), the row,
 * and a trip.stage_changed event with before and after. `patch` carries the
 * columns that go with the move (close reason, confirmed_at …).
 */
export async function moveStage(
  ctx: Ctx,
  trip: TripRow,
  to: TripStage,
  o: {
    receivedCents: number;
    patch?: Parameters<typeof updateTrip>[2];
    summary?: string;
    content?: string | null;
    data?: Record<string, unknown>;
  }
): Promise<string> {
  assertMove(trip.stage, to, { receivedCents: o.receivedCents });
  await updateTrip(ctx.tx, trip.id, { ...o.patch, stage: to });
  // Booked freezes the broker's rate, done locks the commission, Lost cancels it (PORTALS 10.1 row 34).
  await syncTripCommission(ctx, { tripId: trip.id });
  return logEvent(ctx, {
    tripId: trip.id,
    type: EVENT_TYPES.STAGE_CHANGED,
    summary: o.summary ?? `${STAGE_LABELS[trip.stage]} → ${STAGE_LABELS[to]}`,
    content: o.content ?? null,
    before: { stage: trip.stage },
    after: { stage: to, ...o.patch },
    data: o.data,
  });
}

/** Writes an event on this trip. */
export function tripEvent(
  ctx: Ctx,
  tripId: string,
  e: Omit<EventInput, "tripId">
): Promise<string> {
  return logEvent(ctx, { ...e, tripId });
}

/**
 * The amount owed changed (or the trip closed): the trip's open checkouts are
 * cancelled now and their Stripe sessions expired after commit. A Quoted
 * trip's checkout hold goes back to its quote hold (4.3).
 */
export async function cancelCheckouts(
  ctx: Ctx,
  trip: Pick<TripRow, "id" | "stage">
): Promise<void> {
  const sessions = await cancelOpenCheckouts(ctx.tx, trip.id);
  if (trip.stage === "QUOTED") await revertCheckoutHold(ctx, { tripId: trip.id });
  if (sessions.length > 0) ctx.after(() => expireCheckoutSessionsFlow(sessions));
}

/** Imported-calendar clashes staff were warned about on one trip boat. */
export interface AcceptedImportClashes {
  tripBoatId: string;
  boatName: string;
  clashes: readonly ImportClash[];
}

/**
 * Staff were warned about these imported-calendar clashes and went ahead
 * (5.3). Each one not flagged yet gets a trip.import_clash event on its trip
 * boat, in the layout holdTripDates' "warn" writes, so the hourly
 * flagImportClashes doesn't alert the team about a clash staff accepted. Call
 * it after the warnings were acknowledged, under the trip's lock.
 */
export async function recordAcceptedImportClashes(
  ctx: Ctx,
  tripId: string,
  accepted: readonly AcceptedImportClashes[]
): Promise<void> {
  const items = accepted.filter((a) => a.clashes.length > 0);
  if (items.length === 0) return;
  const flagged = await listFlaggedImportClashes(ctx.tx, [
    ...new Set(items.map((a) => a.tripBoatId)),
  ]);
  for (const a of items) {
    for (const c of a.clashes) {
      const key = `${a.tripBoatId}|${importClashKey(c)}`;
      if (flagged.has(key)) continue; // flagged before, or a second calendar with the same event
      flagged.add(key);
      await logEvent(ctx, {
        tripId,
        tripBoatId: a.tripBoatId,
        boatId: c.boatId,
        type: EVENT_TYPES.IMPORT_CLASH,
        summary: `Imported calendar clash accepted by staff: ${a.boatName}'s calendar has ${c.summary ? `"${c.summary}"` : "an event"} at this trip's time.`,
        data: {
          uid: c.uid,
          summary: c.summary,
          startsAt: c.startsAt.toISOString(),
          endsAt: c.endsAt.toISOString(),
          acknowledged: true,
        },
      });
    }
  }
}

/** The trip's email data, read inside the transaction for a message sent after it commits. */
export function emailData(ctx: Ctx, tripId: string): Promise<TripEmailData> {
  return getTripEmailData(ctx.tx, tripId, ctx.now);
}

/**
 * Queues a guest email and/or text for after commit. The text goes only with
 * SMS consent (checked when sending), keyed per number as section 7 says for
 * a second recipient. A guest with no email or phone simply gets nothing on
 * that channel.
 */
export function queueGuestMessage<T extends TemplateName>(
  ctx: Ctx,
  m: {
    template: T;
    data: TemplateData[T];
    dedupeKey: string;
    trip: TripEmailData;
    customerId: string;
    email?: boolean;
    sms?: boolean;
  }
): void {
  const links = { customerId: m.customerId, tripId: m.trip.tripId };
  const email = m.trip.customerEmail;
  const phone = m.trip.customerPhone;
  if ((m.email ?? true) && email) {
    ctx.after(() =>
      sendMessage({
        dedupeKey: m.dedupeKey,
        channel: "EMAIL",
        template: m.template,
        data: m.data,
        to: { address: email, name: m.trip.customerName },
        audience: "guest",
        links,
      })
    );
  }
  if (m.sms && phone) {
    ctx.after(() =>
      sendMessage({
        dedupeKey: `${m.dedupeKey}:to:${phone}`,
        channel: "SMS",
        template: m.template,
        data: m.data,
        to: { address: phone, name: m.trip.customerName },
        audience: "guest",
        links,
        requireConsent: "sms",
      })
    );
  }
}

/** A team alert after commit (alertTeam never throws). */
export function queueTeamAlert(ctx: Ctx, a: TeamAlert): void {
  ctx.after(() => alertTeam(a));
}

/**
 * Tells the team a reserved trip's captain is on another trip at its time, once per boat and
 * captain: when it's reserved, and again when that's the only thing left (`onlyThis`).
 */
export function queueCaptainClashAlert(
  ctx: Ctx,
  trip: { id: string; number: number },
  c: CaptainClash,
  onlyThis: boolean
): void {
  const ref = formatTripRef(trip.number);
  queueTeamAlert(ctx, {
    kind: "captain_clash",
    subject: `${ref}: ${c.captainName} is on two trips at once`,
    heading: "A reserved trip's captain is on another trip at the same time",
    lines: [
      { label: "Trip", value: ref },
      { label: "Boat", value: c.boatName },
      { label: "Captain", value: c.captainName },
      { label: "Also on", value: c.clashes.map((x) => formatTripRef(x.number)).join(", ") },
    ],
    note: onlyThis
      ? "The trip is reserved, not confirmed. Assign another captain to one of them, and it's confirmed within 15 minutes."
      : "The trip is reserved, not confirmed. Assign another captain to one of them. It's confirmed once every boat also has its owner's OK and a captain.",
    link: adminTripUrl(trip.id),
    tripId: trip.id,
    dedupeKey: `team:captain_clash:${onlyThis ? "ready:" : ""}${c.tripBoatId}:${c.captainUserId}`,
  });
}

/** Every boat on the trip has its owner's OK and a captain. */
export async function hasEveryOkAndCaptain(ctx: Ctx, tripId: string): Promise<boolean> {
  const boats = await getTripBoats(ctx.tx, tripId);
  if (boats.length === 0) return false;
  return readyToConfirm(
    confirmationGaps(
      boats.map((b) => ({
        tripBoatId: b.id,
        removedAt: b.removedAt,
        ownerConfirmedAt: b.ownerConfirmedAt,
        captainUserId: b.captainUserId,
      }))
    )
  );
}

/**
 * A Reserved trip whose every boat has the owner's OK and a captain becomes
 * Confirmed (rule 6.3), and the guest is told after commit
 * (guest.trip_confirmed, once per confirmation). True when it moved. A captain
 * who is on another trip at the time can't be there, so it stays Reserved and
 * the team is told: whichever step came last, the clash is caught here. Once it's sorted out on
 * the other trip, the tick confirms this one (confirmReadyTripsFlow).
 */
export async function confirmIfReady(ctx: Ctx, tripId: string): Promise<boolean> {
  const trip = await lockTrip(ctx.tx, tripId);
  if (trip.stage !== "RESERVED") return false;
  if (!(await hasEveryOkAndCaptain(ctx, tripId))) return false;
  const clashes = await captainClashesOnTrip(ctx, tripId);
  if (clashes.length > 0) {
    for (const c of clashes) queueCaptainClashAlert(ctx, trip, c, true);
    return false;
  }
  const { money } = await moneyNow(ctx, tripId);
  await moveStage(ctx, trip, "CONFIRMED", {
    receivedCents: money.receivedCents,
    patch: { confirmedAt: ctx.now, confirmedByUserId: actorUserId(ctx) },
    summary: "Confirmed: every boat has the owner's OK and a captain",
  });
  const data = await emailData(ctx, tripId);
  queueGuestMessage(ctx, {
    template: "guest.trip_confirmed",
    data: { trip: data },
    dedupeKey: `trip_confirmed:${tripId}:${ctx.now.toISOString()}`,
    trip: data,
    customerId: trip.customerId,
  });
  return true;
}

/** A quote hold lasts 1 hour to 14 days (app_setting's own range for quote_hold_hours). */
const MAX_HOLD_HOURS = 336;

/** What's wrong with a hold length (it must be whole hours, 1 to 336), or null. */
export function holdHoursProblem(hours: number): RuleViolation | null {
  return Number.isSafeInteger(hours) && hours >= 1 && hours <= MAX_HOLD_HOURS
    ? null
    : { code: "HOLD_HOURS", message: "A hold lasts from 1 hour to 14 days.", hard: true };
}
