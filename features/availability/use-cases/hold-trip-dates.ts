import { busyWindow } from "@/features/availability/domain/busy-window";
import { logEvent } from "@/features/history/log";
import { lockTrip } from "@/features/trips/queries/trips.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { formatTripRef } from "@/shared/domain/trip-ref";
import {
  HOLD_KINDS,
  TRIP_BUSY_KINDS,
  type BusyKind,
  type TripBusyKind,
} from "@/shared/domain/values";
import { assertNoHardViolations, RuleError, type RuleViolation } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { listTripBoatSlots } from "../queries/busy-time.reads";
import { upsertTripBusy } from "../queries/busy-time.writes";
import {
  findImportClashes,
  importClashKey,
  listFlaggedImportClashes,
  type TripImportClash,
} from "../queries/imported-events.reads";
import { claimSlot, clearExpiredHolds } from "./busy-steps";

/** How firmly each kind holds a date. A row never moves down this list here. */
const STRENGTH: Record<TripBusyKind, number> = {
  QUOTE_HOLD: 0,
  CHECKOUT_HOLD: 1,
  PAYMENT_CLEARING: 2,
  TRIP: 3,
};

function isHold(kind: BusyKind): boolean {
  return (HOLD_KINDS as readonly string[]).includes(kind);
}

function isTripKind(kind: BusyKind): kind is TripBusyKind {
  return (TRIP_BUSY_KINDS as readonly string[]).includes(kind);
}

/**
 * What a trip boat's row becomes when dates are held again (5.1):
 * - It never weakens. A trip or a clearing payment stays one when a hold is
 *   asked for, and a checkout hold isn't cut back to a quote hold here (that's
 *   revertCheckoutHold's job, when the checkout expires).
 * - Two holds keep the later expiry: a checkout hold runs to
 *   greatest(expires_at, session expiry + 5 min), and an extension never
 *   shortens a hold.
 * - The other kinds have no expiry.
 * `current` is the row as it is now, or null when there's none (or it lapsed).
 */
export function nextTripBusy(
  requested: { kind: TripBusyKind; expiresAt: Date | null },
  current: { kind: BusyKind; expiresAt: Date | null } | null
): { kind: TripBusyKind; expiresAt: Date | null } {
  const currentKind = current && isTripKind(current.kind) ? current.kind : null;
  const kind =
    currentKind !== null && STRENGTH[currentKind] > STRENGTH[requested.kind]
      ? currentKind
      : requested.kind;
  if (!isHold(kind)) return { kind, expiresAt: null };
  const expiries = [requested.expiresAt, currentKind !== null ? (current?.expiresAt ?? null) : null]
    .filter((d): d is Date => d !== null)
    .map((d) => d.getTime());
  return { kind, expiresAt: expiries.length > 0 ? new Date(Math.max(...expiries)) : null };
}

function importViolation(clashes: readonly TripImportClash[], hard: boolean): RuleViolation {
  if (hard) {
    // A guest never sees what the owner's other calendar says.
    return { code: "IMPORTED_CLASH", message: "This boat isn't available at that time.", hard };
  }
  const boats = [...new Set(clashes.map((c) => c.boatName))].join(" and ");
  const events = [...new Set(clashes.map((c) => (c.summary ? `"${c.summary}"` : "an event")))];
  return {
    code: "IMPORTED_CLASH",
    message:
      `${boats}'s imported calendar has ${events.join(", ")} at this time. ` +
      "Check with the owner, then go ahead if it's free.",
    hard,
  };
}

/**
 * The clashes not flagged yet on their trip boat, each key once (two calendars
 * can carry the same event). Read under the trip's lock: every writer of
 * trip.import_clash holds it, so none flags a clash another just flagged.
 */
async function unflagged(
  ctx: Ctx,
  clashes: readonly TripImportClash[]
): Promise<TripImportClash[]> {
  if (clashes.length === 0) return [];
  const flagged = await listFlaggedImportClashes(ctx.tx, [
    ...new Set(clashes.map((c) => c.tripBoatId)),
  ]);
  const seen = new Set<string>();
  return clashes.filter((c) => {
    const key = `${c.tripBoatId}|${importClashKey(c)}`;
    if (flagged.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The one writer of trip busy rows (5.2). For each active trip boat, in
 * boat_id order (lock order 5): delete expired holds on the boat, then upsert
 * its row by trip_boat_id. A 23P01 becomes SlotTakenError with the clashing
 * rows read back.
 *
 * The trip is locked first (lock order 1; a no-op when the caller already
 * did). The caller has checked the stage: this only writes the calendar.
 *
 * `imports` (5.3), checked for every boat before anything is written, so
 * one warning lists every clash:
 * - "refuse" (guest flows): a hard RuleError, IMPORTED_CLASH, "not available"
 * - "warn" (staff flows): a warning RuleError until `acknowledgeWarnings`.
 *   Once staff accept, each clash not flagged yet gets a trip.import_clash
 *   event here (no alert: staff have just seen it), so the hourly
 *   flagImportClashes doesn't email the team about it. Returns every clash.
 * - "flag" (a payment landing): never refused. Returns only the clashes not
 *   flagged yet, each with its trip boat; the caller flags them (a
 *   trip.import_clash event with data { uid, startsAt } on the trip boat,
 *   and a team alert keyed team:import_clash:<uid>:<start>:<tripBoatId>).
 * - "skip": not checked.
 * Flagged means once per (uid, start, trip boat): flagImportClashes counts
 * these events, and this skips the ones it wrote.
 */
export const holdTripDates: UseCase<
  {
    tripId: string;
    kind: TripBusyKind;
    expiresAt: Date | null;
    imports: "refuse" | "warn" | "flag" | "skip";
    acknowledgeWarnings?: boolean;
  },
  { importClashes: TripImportClash[] }
> = async (ctx, input) => {
  if (isHold(input.kind) && (!input.expiresAt || input.expiresAt.getTime() <= ctx.now.getTime())) {
    throw new Error(`holdTripDates: a ${input.kind} needs an expiry after now`);
  }
  const trip = await lockTrip(ctx.tx, input.tripId);
  const slots = await listTripBoatSlots(ctx.tx, { tripId: trip.id });
  if (slots.length === 0) return { importClashes: [] };
  const planned = slots.map((slot) => ({
    slot,
    window: busyWindow(slot.startsAt, slot.endsAt, slot.turnaroundMinutes),
  }));

  const clashes: TripImportClash[] = [];
  if (input.imports !== "skip") {
    for (const { slot, window } of planned) {
      const found = await findImportClashes(ctx.tx, [
        { boatId: slot.boatId, startsAt: window.startsAt, busyUntil: window.busyUntil },
      ]);
      for (const c of found) {
        clashes.push({
          ...c,
          tripBoatId: slot.tripBoatId,
          tripId: trip.id,
          tripRef: formatTripRef(trip.number),
          boatName: slot.boatName,
          timezone: slot.timezone,
        });
      }
    }
    if (clashes.length > 0 && input.imports === "refuse") {
      throw new RuleError([importViolation(clashes, true)]);
    }
    if (clashes.length > 0 && input.imports === "warn") {
      assertNoHardViolations([importViolation(clashes, false)], input.acknowledgeWarnings ?? false);
    }
  }

  const ownTripBoatIds = slots.map((s) => s.tripBoatId);
  for (const { slot, window } of planned) {
    const cleared = await clearExpiredHolds(ctx, [slot.boatId], trip.id);
    const lapsed =
      cleared.some((h) => h.tripBoatId === slot.tripBoatId) ||
      (slot.busy !== null &&
        isHold(slot.busy.kind) &&
        (slot.busy.expiresAt === null || slot.busy.expiresAt.getTime() < ctx.now.getTime()));
    const next = nextTripBusy(
      { kind: input.kind, expiresAt: input.expiresAt },
      lapsed ? null : slot.busy
    );
    await claimSlot(
      ctx,
      { boatId: slot.boatId, startsAt: window.startsAt, busyUntil: window.busyUntil },
      ownTripBoatIds,
      (tx) =>
        upsertTripBusy(tx, {
          tripBoatId: slot.tripBoatId,
          boatId: slot.boatId,
          kind: next.kind,
          startsAt: window.startsAt,
          endsAt: window.endsAt,
          busyUntil: window.busyUntil,
          expiresAt: next.expiresAt,
        })
    );
  }

  if (input.imports === "flag") return { importClashes: await unflagged(ctx, clashes) };
  if (input.imports === "warn") {
    for (const c of await unflagged(ctx, clashes)) {
      await logEvent(ctx, {
        tripId: c.tripId,
        tripBoatId: c.tripBoatId,
        boatId: c.boatId,
        type: EVENT_TYPES.IMPORT_CLASH,
        summary: `Imported calendar clash accepted by staff: ${c.boatName}'s calendar has ${c.summary ? `"${c.summary}"` : "an event"} at this trip's time.`,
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
  return { importClashes: clashes };
};
