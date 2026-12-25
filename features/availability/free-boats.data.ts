import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { ownerNameFor } from "@/features/owner-accounts/domain/owner-name";
import { portalCan, type StaffPortal } from "@/features/trips/staff-portal";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { regionIdSchema } from "@/shared/lib/validation/common";
import {
  findFreeBoats as findFree,
  nextFreeStart,
  type FleetBoatFacts,
  type FindInput,
  type SlotQuote,
} from "./domain/free-boats";
import { parseSlotLength, parseStartMinute } from "./domain/slot";
import type { BusyBoatCard, FindBoat, FreeBoatCard, FreeBoatsResult } from "./fleet.types";
import { BOAT_SIZES } from "./fleet.types";
import { captainCostEstimate, loadFindFacts } from "./queries/fleet.reads";

/**
 * Find a free boat (PORTALS 9.4, 9.5): one door for the Calendar's Find bar,
 * the composer's Free boats and the lead face. Staff who build trips (admins
 * and brokers) may ask; KOS keeps, owner pay and the low-margin flag are only
 * for viewers with trip:view-economics. The page's portal decides what it
 * shows: the broker portal's answer is a broker's, even for an admin
 * (staff-portal.ts).
 */

const querySchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.")
    .refine((d) => {
      const t = new Date(`${d}T00:00:00Z`);
      return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
    }, "Pick a date."),
  start: z.string().transform((s, ctx) => {
    const minute = parseStartMinute(s);
    if (minute === null) {
      ctx.addIssue({ code: "custom", message: "Pick a start time." });
      return z.NEVER;
    }
    return minute;
  }),
  length: z.union([z.string(), z.number()]).transform((v, ctx) => {
    const length = parseSlotLength(String(v));
    if (length === null) {
      ctx.addIssue({ code: "custom", message: "Pick a length." });
      return z.NEVER;
    }
    return length;
  }),
  guests: z.coerce.number().int().min(1, "At least one guest.").max(1000),
  regionId: regionIdSchema.nullish(),
  ownerAccountId: z.string().guid().nullish(),
  size: z.enum(BOAT_SIZES).nullish(),
});

/** A quote without what only economics viewers see. */
function guestSideQuote(quote: SlotQuote | null): SlotQuote | null {
  if (!quote) return null;
  return {
    ...quote,
    ownerPayCents: null,
    captainCents: null,
    kosKeepsCents: null,
    keepsPercent: null,
    lowMargin: false,
  };
}

function card(
  b: { boat: FleetBoatFacts; startsAt: Date; endsAt: Date; approval: FindBoat["approval"] },
  seesOwners: boolean
): FindBoat {
  return {
    boatId: b.boat.boatId,
    name: b.boat.name,
    image: b.boat.image,
    model: b.boat.model,
    capacity: b.boat.capacity,
    ownerName: ownerNameFor(b.boat.ownerName, b.boat.ownerIsHouse, seesOwners),
    ownerIsHouse: b.boat.ownerIsHouse,
    timezone: b.boat.timezone,
    approval: b.approval,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
  };
}

/**
 * raw: `{ date: "2026-11-21", start: "10:00", length: "4" | "day", guests,
 * regionId?, ownerAccountId?, size? }`. Every live boat in the filters that
 * seats the group, free (best fit first, with its price) or not (with why);
 * with nothing free, the next start that day when something is. For anyone
 * the Calendar opens for (trip:view, as getFleetCalendar): Finance find a
 * free boat too. Starting a trip from one is trip:create's (the screen
 * offers New trip only then, and the composer's door checks it).
 */
export async function findFreeBoats(
  raw: unknown,
  portal: StaffPortal = "admin"
): Promise<FreeBoatsResult> {
  const user = await assertCan({ trip: ["view"] });
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  const input = parseOrThrow(querySchema, raw);
  const economics = portalCan(user, portal, { trip: ["view-economics"] });
  // Owners' names, and what a block or an imported event is, are for staff who
  // see every trip (PORTALS 5.1): a broker reads Busy, and can't filter by owner.
  const viewAll = portalCan(user, portal, { trip: ["view-all"] });
  const size = input.size ?? null;

  const { boats, busy, imports } = await loadFindFacts(
    db,
    {
      regionId: input.regionId ?? null,
      ownerAccountId: viewAll ? (input.ownerAccountId ?? null) : null,
      size,
      minSeats: input.guests,
    },
    input.date
  );
  const policy = await getPolicy(db);
  const captainEstimateCents = economics ? await captainCostEstimate(db) : null;

  const find: FindInput = {
    boats,
    busy,
    imports,
    date: input.date,
    startMinute: input.start,
    length: input.length,
    guests: input.guests,
    now: new Date(),
    serviceFeeBps: policy.serviceFeeBps,
    captainEstimateCents,
    detailed: viewAll,
  };
  const result = findFree(find);
  const free: FreeBoatCard[] = result.free.map((f) => ({
    ...card(f, viewAll),
    quote: economics ? f.quote : guestSideQuote(f.quote),
  }));
  const notFree: BusyBoatCard[] = result.busy.map((b) => ({
    ...card(b, viewAll),
    reason: b.reason,
  }));

  return {
    query: {
      date: input.date,
      startMinute: input.start,
      length: input.length,
      guests: input.guests,
      regionId: input.regionId ?? null,
      ownerAccountId: viewAll ? (input.ownerAccountId ?? null) : null,
      size,
    },
    free,
    busy: notFree,
    next: free.length === 0 ? nextFreeStart(find) : null,
    captainEstimateCents,
    canSeeEconomics: economics,
  };
}
