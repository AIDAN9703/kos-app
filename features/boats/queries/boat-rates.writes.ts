import { and, asc, eq, exists, inArray, or, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { boatRates, boats, ownerAccounts, tripBoats, tripLines } from "@/database/schema";
import type { OwnerApproval, RateUnit, RegionId } from "@/shared/domain/values";
import { AccessDenied, ConflictError, InvalidFields, isUniqueViolation } from "@/shared/lib/errors";

/** The boat columns the booking rules read. */
export interface BoatBookingPatch {
  regionId?: RegionId | null;
  markupPercent?: number;
  cleaningFeeCents?: number | null;
  operatingStartMinute?: number | null;
  operatingEndMinute?: number | null;
  advanceNoticeHours?: number | null;
  turnaroundMinutes?: number;
  minRentalHours?: number | null;
  insuranceExpiry?: Date | null;
  instantBook?: boolean;
  /** Ask the owner before each booking, or pre-approved (0091). */
  ownerApproval?: OwnerApproval;
  active?: boolean;
  capacity?: number;
  feedTokenVersion?: number;
}

type BookingKey = keyof BoatBookingPatch;
type BookingColumns = { [K in BookingKey]-?: Exclude<BoatBookingPatch[K], undefined> };

const BOOKING_COLUMNS = {
  regionId: boats.regionId,
  markupPercent: boats.markupPercent,
  cleaningFeeCents: boats.cleaningFeeCents,
  operatingStartMinute: boats.operatingStartMinute,
  operatingEndMinute: boats.operatingEndMinute,
  advanceNoticeHours: boats.advanceNoticeHours,
  turnaroundMinutes: boats.turnaroundMinutes,
  minRentalHours: boats.minRentalHours,
  insuranceExpiry: boats.insuranceExpiry,
  instantBook: boats.instantBook,
  ownerApproval: boats.ownerApproval,
  active: boats.active,
  capacity: boats.capacity,
  feedTokenVersion: boats.feedTokenVersion,
} as const;
const BOOKING_KEYS = Object.keys(BOOKING_COLUMNS) as BookingKey[];

/** A locked boat: its booking columns, plus what the rate and settings rules need to know. */
export interface LockedBoat extends BookingColumns {
  id: string;
  name: string;
  ownerAccountId: string;
  ownerIsHouse: boolean;
  listingStatus: "DRAFT" | "IN_REVIEW" | "CHANGES_REQUESTED" | "APPROVED";
}

/**
 * Locks the boat row for a rates or settings change, so two edits to one boat
 * run one after the other. FOR NO KEY UPDATE, not FOR UPDATE: new trip boats
 * and busy rows reference the boat (a KEY SHARE lock), and they don't wait on
 * it. AccessDenied 404 when there's no such boat.
 */
export async function lockBoat(tx: Tx, boatId: string): Promise<LockedBoat> {
  const [row] = await tx
    .select({
      id: boats.id,
      name: boats.name,
      ownerAccountId: boats.ownerAccountId,
      ownerIsHouse: ownerAccounts.isHouse,
      listingStatus: boats.listingStatus,
      ...BOOKING_COLUMNS,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .where(eq(boats.id, boatId))
    .for("no key update", { of: boats });
  if (!row) throw new AccessDenied("That boat doesn't exist.", 404);
  return { ...row, regionId: row.regionId as RegionId | null };
}

/**
 * Approves a listing an owner made, as staff turn it on. There is no review
 * queue (rule 3.4): turning a listing on from the boat form is the approval,
 * and the boat_live_requires_approval CHECK needs it before `active`.
 */
export async function approveListing(
  tx: Tx,
  boatId: string,
  r: { userId: string | null; at: Date }
): Promise<void> {
  await tx
    .update(boats)
    .set({
      listingStatus: "APPROVED",
      listingReviewedAt: r.at,
      listingReviewedByUserId: r.userId,
      listingReviewNote: null,
      updatedAt: sql`now()`,
    })
    .where(eq(boats.id, boatId));
}

/** What an event row records of one rate (before/after). */
export interface RateSnapshot {
  id: string;
  unit: RateUnit;
  quantity: number;
  ownerNetCents: number | null;
  guestPriceCents: number;
  guestPriceSetByStaff: boolean;
  label: string | null;
  description: string | null;
  isActive: boolean;
  sortOrder: number;
}

type NewRate = typeof boatRates.$inferInsert;
const RATE_FIELDS = [
  "unit",
  "quantity",
  "ownerNetCents",
  "guestPriceCents",
  "guestPriceSetByStaff",
  "label",
  "description",
  "isActive",
  "sortOrder",
] as const satisfies readonly (keyof NewRate & keyof RateSnapshot)[];

const lengthKey = (r: { unit: string; quantity: number }) => `${r.unit}:${r.quantity}`;

async function rateSnapshots(tx: Tx, boatId: string, lock: boolean): Promise<RateSnapshot[]> {
  const query = tx
    .select({
      id: boatRates.id,
      unit: boatRates.unit,
      quantity: boatRates.quantity,
      ownerNetCents: boatRates.ownerNetCents,
      guestPriceCents: boatRates.guestPriceCents,
      guestPriceSetByStaff: boatRates.guestPriceSetByStaff,
      label: boatRates.label,
      description: boatRates.description,
      isActive: boatRates.isActive,
      sortOrder: boatRates.sortOrder,
    })
    .from(boatRates)
    .where(eq(boatRates.boatId, boatId))
    .orderBy(
      asc(boatRates.sortOrder),
      asc(boatRates.unit),
      asc(boatRates.quantity),
      asc(boatRates.id)
    );
  return lock ? query.for("update") : query;
}

/**
 * The rates a trip boat or a trip line was priced from. They're turned off
 * rather than deleted: deleting one would null those links on past trips
 * (ON DELETE SET NULL), and lock trip rows out of the lock order.
 */
async function ratesInUse(tx: Tx, rateIds: string[]): Promise<Set<string>> {
  if (rateIds.length === 0) return new Set();
  const rows = await tx
    .select({ id: boatRates.id })
    .from(boatRates)
    .where(
      and(
        inArray(boatRates.id, rateIds),
        or(
          exists(
            tx
              .select({ one: sql`1` })
              .from(tripBoats)
              .where(eq(tripBoats.rateId, boatRates.id))
          ),
          exists(
            tx
              .select({ one: sql`1` })
              .from(tripLines)
              .where(eq(tripLines.rateId, boatRates.id))
          )
        )
      )
    );
  return new Set(rows.map((r) => r.id));
}

/**
 * Makes `rates` the boat's whole set of rates, keeping ids:
 * - a rate with an `id` updates that rate (it must be one of this boat's);
 * - a rate without one updates the boat's rate of the same length, if any;
 * - anything else is a new rate;
 * - the boat's rates left unmatched are deleted, unless a trip was priced
 *   from one: that one is turned off instead, so the trip keeps its link.
 * Rows that don't change aren't touched. A field left undefined keeps its
 * value. Returns the whole set before and after, as RateSnapshot[].
 *
 * Rate lengths are unique per boat, so deletes run first, then the updates
 * (a rate moving to a length another one is leaving waits for it), then the
 * inserts. Two rates swapping lengths in one save is refused, and so is
 * moving a rate onto the length of one that was turned off (ConflictError).
 */
export async function replaceRates(
  tx: Tx,
  boatId: string,
  rates: (typeof boatRates.$inferInsert)[],
  userId: string | null
): Promise<{ before: unknown[]; after: unknown[] }> {
  const seen = new Set<string>();
  const seenIds = new Set<string>();
  for (const r of rates) {
    const key = lengthKey(r);
    if (seen.has(key)) throw new InvalidFields({ rates: ["Two rates have the same length."] });
    if (r.id !== undefined && seenIds.has(r.id)) {
      throw new InvalidFields({ rates: ["The same rate is in the list twice."] });
    }
    seen.add(key);
    if (r.id !== undefined) seenIds.add(r.id);
  }

  const before = await rateSnapshots(tx, boatId, true);
  const byId = new Map(before.map((r) => [r.id, r]));
  const unmatched = new Map(before.map((r) => [lengthKey(r), r]));
  const updates: { current: RateSnapshot; next: RateSnapshot; patch: Partial<NewRate> }[] = [];
  const inserts: NewRate[] = [];

  // Matching by id first, so a rate keeps its id when its length changes.
  const pending: NewRate[] = [];
  const matched = new Map<NewRate, RateSnapshot>();
  for (const r of rates) {
    if (r.id === undefined) {
      pending.push(r);
      continue;
    }
    const current = byId.get(r.id);
    if (!current)
      throw new ConflictError(
        "A rate in this list isn't on this boat any more. Reload and try again."
      );
    matched.set(r, current);
    unmatched.delete(lengthKey(current));
  }
  for (const r of pending) {
    const current = unmatched.get(lengthKey(r));
    if (current) {
      matched.set(r, current);
      unmatched.delete(lengthKey(current));
    } else {
      inserts.push({ ...r, id: undefined, boatId, updatedByUserId: userId });
    }
  }
  for (const [r, current] of matched) {
    const patch: Partial<NewRate> = {};
    for (const field of RATE_FIELDS) {
      const value = r[field];
      if (value !== undefined && value !== current[field]) Object.assign(patch, { [field]: value });
    }
    if (Object.keys(patch).length > 0) {
      updates.push({ current, next: { ...current, ...patch } as RateSnapshot, patch });
    }
  }

  const left = [...unmatched.values()];
  const inUse = await ratesInUse(
    tx,
    left.map((r) => r.id)
  );
  const deleted = left.filter((r) => !inUse.has(r.id));
  const turnedOff = left.filter((r) => inUse.has(r.id));
  for (const current of turnedOff) {
    if (current.isActive) {
      updates.push({ current, next: { ...current, isActive: false }, patch: { isActive: false } });
    }
  }
  // A rate turned off keeps its length, so another rate can't move onto it in this save.
  const keptLengths = new Set(turnedOff.map(lengthKey));
  const movesOntoKept = updates.some(
    (u) => !keptLengths.has(lengthKey(u.current)) && keptLengths.has(lengthKey(u.next))
  );
  if (movesOntoKept) {
    throw new ConflictError(
      "A rate you removed priced earlier trips, so it stays on the boat (turned off) and keeps its length. Edit that rate instead."
    );
  }

  try {
    for (const r of deleted) await tx.delete(boatRates).where(eq(boatRates.id, r.id));

    // Who holds each length while the updates run.
    const holder = new Map<string, string>();
    for (const r of before) if (!deleted.includes(r)) holder.set(lengthKey(r), r.id);
    const queue = [...updates];
    while (queue.length > 0) {
      const index = queue.findIndex((u) => {
        const owner = holder.get(lengthKey(u.next));
        return owner === undefined || owner === u.current.id;
      });
      // A cycle (two rates swapping lengths): let the unique constraint refuse it.
      const [u] = queue.splice(index === -1 ? 0 : index, 1);
      await tx
        .update(boatRates)
        .set({ ...u.patch, updatedByUserId: userId, updatedAt: sql`now()` })
        .where(eq(boatRates.id, u.current.id));
      if (holder.get(lengthKey(u.current)) === u.current.id) holder.delete(lengthKey(u.current));
      holder.set(lengthKey(u.next), u.current.id);
    }

    if (inserts.length > 0) await tx.insert(boatRates).values(inserts);
  } catch (error) {
    if (isUniqueViolation(error, "boat_rate_length_unique")) {
      throw new ConflictError("Two rates would have the same length. Save one change at a time.");
    }
    throw error;
  }

  const after =
    deleted.length + updates.length + inserts.length === 0
      ? before
      : await rateSnapshots(tx, boatId, false);
  return { before, after };
}

const sameValue = (a: unknown, b: unknown) =>
  a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b;

/**
 * Writes the booking columns the patch sets (undefined = leave it). Returns
 * only what changed, before and after, for the event row. The caller checks
 * the rules first; the CHECKs (a live boat needs a region, operating hours in
 * order) are the backstop.
 */
export async function updateBoatBookingColumns(
  tx: Tx,
  boatId: string,
  patch: BoatBookingPatch
): Promise<{ before: BoatBookingPatch; after: BoatBookingPatch }> {
  const keys = BOOKING_KEYS.filter((k) => patch[k] !== undefined);
  if (keys.length === 0) return { before: {}, after: {} };

  const [row] = await tx
    .select(BOOKING_COLUMNS)
    .from(boats)
    .where(eq(boats.id, boatId))
    .for("no key update");
  if (!row) throw new AccessDenied("That boat doesn't exist.", 404);

  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};
  for (const k of keys) {
    if (sameValue(row[k], patch[k])) continue;
    before[k] = row[k];
    after[k] = patch[k];
  }
  if (Object.keys(after).length > 0) {
    await tx
      .update(boats)
      .set({ ...(after as BoatBookingPatch), updatedAt: sql`now()` })
      .where(eq(boats.id, boatId));
  }
  return { before: before as BoatBookingPatch, after: after as BoatBookingPatch };
}
