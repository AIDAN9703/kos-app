import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import type { CalendarItem } from "@/features/trips/board.types";
import { openableTrips } from "@/features/trips/domain/staff-scope";
import { portalCan, tripsBaseFor, type StaffPortal } from "@/features/trips/staff-portal";
import { tripStaffOf } from "@/features/trips/queries/trip-staff.reads";
import { listCalendar } from "@/features/trips/queries/trip-views.reads";
import { DEFAULT_TIMEZONE, localDate } from "@/shared/domain/local-time";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { regionIdSchema } from "@/shared/lib/validation/common";
import { scopeGridItem } from "./domain/calendar-scope";
import {
  GRID_RANGES,
  gridDays,
  gridReadRange,
  layoutRow,
  type GridItem,
  type GridItemKind,
} from "./domain/fleet-calendar";
import { clashingItemIds } from "./domain/import-clash";
import { BOAT_SIZES, type FleetCalendarVM } from "./fleet.types";
import { listBusy } from "./queries/busy-time.reads";
import { listBoatOwners, listFleetBoats, listTripGuestNames } from "./queries/fleet.reads";
import { findImportClashes } from "./queries/imported-events.reads";

/**
 * The Calendar pill (PORTALS 9.5): boats as rows, days as columns, with
 * every trip, hold, block and imported event on them. With Find on, the page
 * passes the free boats' ids, in fit order, and the rows are just those.
 *
 * Admins see everything. A broker (5.1) gets the same grid, read-only:
 * - guests' names and links only on their own trips; every other trip and
 *   hold, unassigned ones included, every block and every imported event is
 *   just "Busy" for its hours (scopeGridItem)
 * - no owners' names: the owner filter is the admin's, and a broker's
 *   ?owner is ignored, as in Find a free boat
 * - trips open, and new ones start, under /brokers/trips; boats don't open.
 * The portal is the page's (its route), not the viewer's roles: an admin
 * who opens the broker portal's Calendar gets the broker's (staff-portal.ts).
 *
 * Rows: boats with something on in the range first, then by length (feet)
 * and name, so the busy boats aren't buried under a hundred empty rows.
 */

const localDay = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((d) => {
    const t = new Date(`${d}T00:00:00Z`);
    return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
  }, "Pick a date.");

const inputSchema = z.object({
  from: localDay.nullish(),
  range: z.enum(GRID_RANGES).nullish(),
  regionId: regionIdSchema.nullish(),
  ownerAccountId: z.string().guid().nullish(),
  size: z.enum(BOAT_SIZES).nullish(),
  boatIds: z.array(z.string().guid()).max(1000).nullish(),
});

const KINDS: Record<CalendarItem["kind"], GridItemKind> = {
  TRIP: "trip",
  HOLD: "hold",
  BLOCK: "block",
  IMPORTED: "import",
};

/**
 * raw: `{ from?, range?: "14" | "week" | "month", regionId?, ownerAccountId?,
 * size?, boatIds? }`. From today (on the company's clock) for 14 days by
 * default. Completed trips are on it; Lost and Cancelled ones aren't.
 */
export async function getFleetCalendar(
  raw: unknown,
  portal: StaffPortal = "admin"
): Promise<FleetCalendarVM> {
  const user = await assertCan({ trip: ["view"] });
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  const input = parseOrThrow(inputSchema, raw);
  const viewer = { userId: user.id, viewAll: portalCan(user, portal, { trip: ["view-all"] }) };
  const today = localDate(new Date(), DEFAULT_TIMEZONE);
  const range = input.range ?? "14";
  const days = gridDays(input.from ?? today, range);
  const read = gridReadRange(days);
  const regionId = input.regionId ?? null;
  const ownerAccountId = viewer.viewAll ? (input.ownerAccountId ?? null) : null;
  const size = input.size ?? null;

  const items = await listCalendar(db, read, {
    regionId: regionId ?? undefined,
    ownerAccountIds: ownerAccountId ? [ownerAccountId] : undefined,
    boatIds: input.boatIds ?? undefined,
  });
  const onCalendar = [...new Set(items.map((i) => i.boatId))];
  const boats = await listFleetBoats(db, {
    regionId,
    ownerAccountId,
    size,
    alsoIds: onCalendar,
    onlyIds: input.boatIds ?? undefined,
  });
  if (input.boatIds) {
    const order = new Map(input.boatIds.map((id, i) => [id, i]));
    boats.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  }

  const busy = await listBusy(db, onCalendar, read);
  const notes = new Map(busy.map((b) => [b.id, b.note]));
  const imports = await findImportClashes(
    db,
    busy
      .filter((b) => b.tripBoatId !== null)
      .map((b) => ({ boatId: b.boatId, startsAt: b.startsAt, busyUntil: b.busyUntil }))
  );
  const clashing = clashingItemIds({ trips: items, busy, imports });
  const tripIds = items.flatMap((i) => (i.tripId ? [i.tripId] : []));
  const opens = viewer.viewAll
    ? new Set(tripIds)
    : openableTrips(tripIds, await tripStaffOf(db, tripIds), viewer);
  const guests = await listTripGuestNames(db, [...opens]);

  const byBoat = new Map<string, GridItem[]>();
  for (const [n, i] of items.entries()) {
    const gridItem: GridItem = scopeGridItem(
      {
        id: i.id,
        boatId: i.boatId,
        kind: KINDS[i.kind],
        startsAt: i.startsAt,
        endsAt: i.endsAt,
        tripId: i.tripId,
        tripRef: i.tripRef,
        guestName: i.tripId ? (guests.get(i.tripId) ?? null) : null,
        busyKind: i.busyKind,
        // A block's own note; an imported event's summary is its label.
        note:
          i.kind === "BLOCK" ? (notes.get(i.id) ?? null) : i.kind === "IMPORTED" ? i.label : null,
        clash: clashing.has(i.id),
        ownerAsked: i.ownerAsked ?? false,
      },
      viewer,
      opens,
      `busy-${n}`
    );
    byBoat.set(i.boatId, [...(byBoat.get(i.boatId) ?? []), gridItem]);
  }

  const rows = boats.map((b) => ({
    boatId: b.id,
    name: b.name,
    image: b.image,
    model: b.model,
    capacity: b.capacity,
    timezone: b.timezone,
    items: byBoat.get(b.id) ?? [],
  }));
  if (!input.boatIds) {
    // Busy first (something on a day shown, not just in the read's margin); the sort is
    // stable, so each part keeps the query's length-then-name order.
    const busy = (r: (typeof rows)[number]) =>
      r.items.length > 0 && layoutRow(r.items, days, r.timezone).placed.length > 0 ? 1 : 0;
    const rank = new Map(rows.map((r) => [r.boatId, busy(r)]));
    rows.sort((a, b) => (rank.get(b.boatId) ?? 0) - (rank.get(a.boatId) ?? 0));
  }

  return {
    from: days[0],
    range,
    days,
    today,
    rows,
    owners: viewer.viewAll ? await listBoatOwners(db) : [],
    canBlock: portalCan(user, portal, { boat: ["block"] }),
    startsTrips: portalCan(user, portal, { trip: ["create"] }),
    tripsBase: tripsBaseFor(user, portal),
    // Boat pages are the admin portal's, for staff whose role opens them (its door: boat:edit).
    opensBoats: portal === "admin" && user.isStaff && portalCan(user, portal, { boat: ["edit"] }),
    othersBusy: !viewer.viewAll,
  };
}
