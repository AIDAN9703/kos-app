import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { RuleViolation } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { jobViolation } from "../domain/crew-rules";
import { findCaptainClashes, getCaptainFacts, getTripBoats } from "../queries/trip-boats.reads";
import { lockCaptain } from "../queries/trip-boats.writes";
import { getUserName } from "../queries/trips.reads";

/**
 * Rule 12.2's captain checks (5.5), shared by assigning a captain, moving a
 * captained boat, and a trip starting to hold its dates. Not in the barrel.
 */

/**
 * Each captain's advisory lock, once and in id order (lock order 6, after the
 * trip), so two edits that share captains can't deadlock.
 */
export async function lockCaptains(ctx: Ctx, userIds: readonly (string | null)[]): Promise<void> {
  const ids = [...new Set(userIds.filter((id): id is string => id !== null))].sort();
  for (const id of ids) await lockCaptain(ctx.tx, id);
}

/** A captain on a trip boat's time and guests. */
export interface CaptainSlot {
  tripBoatId: string;
  startsAt: Date;
  endsAt: Date;
  guestCount: number;
}

function captainBusy(name: string, clashes: readonly { number: number }[]): RuleViolation {
  return {
    code: "CAPTAIN_BUSY",
    message: `${name} is on ${clashes.map((c) => formatTripRef(c.number)).join(", ")} at that time.`,
    hard: true,
  };
}

/**
 * The 5.5 checks for this captain on this slot. Run them under the captain's
 * lock (lockCaptains). `checks` is what the change can break:
 * - "all" (a new captain, or a new time): first the login, which holds the
 *   captain role and isn't deactivated (crew-rules; when it fails, that's the
 *   only answer). Then ACTIVE, licensed through the trip's last local day (a
 *   license with no expiry on file can't be shown valid), and on no other
 *   Quoted, Reserved or Confirmed trip boat at the time: all hard. Then the
 *   guest count.
 * - "guests" (a new guest count only): max_passengers, when set, at least the
 *   guest count: a warning.
 */
export async function captainViolations(
  ctx: Ctx,
  captainUserId: string,
  slot: CaptainSlot,
  o: { timezone: string; checks: "all" | "guests" }
): Promise<RuleViolation[]> {
  const facts = await getCaptainFacts(ctx.tx, captainUserId);
  const name = (await getUserName(ctx.tx, captainUserId)) ?? "The captain";
  if (!facts) {
    return [{ code: "NOT_A_CAPTAIN", message: `${name} has no captain profile.`, hard: true }];
  }
  const v: RuleViolation[] = [];
  if (o.checks === "all") {
    const login = jobViolation({ name, roles: facts.roles, banned: facts.banned }, "captain");
    if (login) return [login];
    if (facts.status !== "ACTIVE") {
      v.push({ code: "CAPTAIN_INACTIVE", message: `${name} isn't an active captain.`, hard: true });
    }
    // The last moment on the water: a trip ending at midnight ends on the day before.
    const lastMoment =
      slot.endsAt > slot.startsAt ? new Date(slot.endsAt.getTime() - 1) : slot.startsAt;
    if (facts.licenseExpiry === null) {
      v.push({
        code: "LICENSE_UNKNOWN",
        message: `${name}'s license expiry isn't on file: add it to their captain profile first.`,
        hard: true,
      });
    } else if (localDate(facts.licenseExpiry, o.timezone) < localDate(lastMoment, o.timezone)) {
      v.push({
        code: "LICENSE_EXPIRED",
        message: `${name}'s license expires before this trip ends.`,
        hard: true,
      });
    }
    const clashes = await findCaptainClashes(
      ctx.tx,
      captainUserId,
      slot.startsAt,
      slot.endsAt,
      slot.tripBoatId
    );
    if (clashes.length > 0) v.push(captainBusy(name, clashes));
  }
  if (facts.maxPassengers !== null && facts.maxPassengers < slot.guestCount) {
    v.push({
      code: "CAPTAIN_MAX_PASSENGERS",
      message: `${name} takes up to ${facts.maxPassengers} guests; this boat has ${slot.guestCount}.`,
      hard: false,
    });
  }
  return v;
}

/** A captained boat of the trip whose captain is on another trip at its time. */
export interface CaptainClash {
  tripBoatId: string;
  boatName: string;
  captainUserId: string;
  captainName: string;
  clashes: { tripBoatId: string; tripId: string; number: number }[];
  violation: RuleViolation;
}

/**
 * A Requested trip is about to hold its dates (a quote, or reserving): its
 * captains weren't counted as busy until now (5.5 counts Quoted, Reserved and
 * Confirmed trips), so each one's other trips are checked under their locks.
 * Staff paths refuse a clash; a payment landing flags it.
 */
export async function captainClashesOnTrip(ctx: Ctx, tripId: string): Promise<CaptainClash[]> {
  const boats = (await getTripBoats(ctx.tx, tripId)).filter((b) => b.captainUserId !== null);
  if (boats.length === 0) return [];
  await lockCaptains(
    ctx,
    boats.map((b) => b.captainUserId)
  );
  const out: CaptainClash[] = [];
  for (const b of boats) {
    const captainUserId = b.captainUserId!;
    const clashes = await findCaptainClashes(ctx.tx, captainUserId, b.startsAt, b.endsAt, b.id);
    if (clashes.length === 0) continue;
    const captainName = (await getUserName(ctx.tx, captainUserId)) ?? "The captain";
    out.push({
      tripBoatId: b.id,
      boatName: b.boatName,
      captainUserId,
      captainName,
      clashes,
      violation: captainBusy(`${b.boatName}'s captain, ${captainName},`, clashes),
    });
  }
  return out;
}
