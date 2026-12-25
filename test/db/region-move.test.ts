import { and, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  boatExternalCalendarEvents,
  boatExternalCalendars,
  boatRates,
  boats,
  tripBoats,
  trips,
} from "@/database/schema";
import { addBlock } from "@/features/availability/use-cases/add-block";
import { removeBlock } from "@/features/availability/use-cases/remove-block";
import { putBoatsLive, setBoatsRegion } from "@/features/boats/boat-rates.data";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import { listCrewWork, listOwnerWaiting } from "@/features/people/queries/people.reads";
import { addTripBoat } from "@/features/trips/use-cases/add-trip-boat";
import { dropTripBoat } from "@/features/trips/use-cases/drop-trip-boat";
import { markTripLost } from "@/features/trips/use-cases/mark-trip-lost";
import { reopenTrip } from "@/features/trips/use-cases/reopen-trip";
import { updateTripDetails } from "@/features/trips/use-cases/update-trip-details";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { endOfLocalDay } from "@/shared/domain/local-time";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  eventsOf,
  makeBoat,
  makeCaptain,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  refigure,
  sessionOf,
  tripBoatsOf,
  tripRow,
  tripWindow,
} from "./setup";

/**
 * A boat moves to another region (updateBoatBookingSettings): its open trips go with it where the
 * clock is the same (Miami and Connecticut), and the move is refused where a trip's or a block's
 * time would change (Chicago), or while a trip has another boat too. Nothing is re-timed. The
 * insurance keeps its day, and the person pages read a trip on the trip's clock.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => request.user,
    can: (user: { roles: Role[] }, asked: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, asked),
  };
});

const MIAMI = "America/New_York";
const CHICAGO = "America/Chicago";
let staff: StaffActor;

beforeAll(async () => {
  const roles: Role[] = ["admin", "superadmin"];
  ({ actor: staff } = await makeStaff(roles));
  request.user = sessionOf(staff.userId, roles);
});

const move = (boatId: string, regionId: string) =>
  runUseCase(updateBoatBookingSettings, { boatId, patch: { regionId } }, staff);

async function boatRow(boatId: string) {
  const [row] = await db
    .select({ regionId: boats.regionId, insuranceExpiry: boats.insuranceExpiry })
    .from(boats)
    .where(eq(boats.id, boatId));
  return row;
}

describe("to a region on the same clock", () => {
  it("takes the open trips along, times untouched, and they can still be changed", async () => {
    const { boatId, name } = await makeBoat();
    const open = await makeQuotedTrip(staff, boatId, { window: tripWindow(40) });
    const closed = await makeQuotedTrip(staff, boatId, { window: tripWindow(41) });
    await runUseCase(markTripLost, { tripId: closed.tripId, reason: "PRICE" }, staff);
    const [before] = await tripBoatsOf(open.tripId);

    await move(boatId, "connecticut");
    expect(await boatRow(boatId)).toMatchObject({ regionId: "connecticut" });
    expect(await tripRow(open.tripId)).toMatchObject({ regionId: "connecticut" });
    // A closed trip stays where it ran.
    expect(await tripRow(closed.tripId)).toMatchObject({ regionId: "miami" });
    const [after] = await tripBoatsOf(open.tripId);
    expect([after.startsAt, after.endsAt]).toEqual([before.startsAt, before.endsAt]);
    expect(await eventsOf(open.tripId, EVENT_TYPES.DETAILS_CHANGED)).toEqual([
      expect.objectContaining({
        summary: `Region changed to Connecticut, with ${name}`,
        before: { regionId: "miami" },
        after: { regionId: "connecticut" },
      }),
    ]);

    // Reopened, it goes where its boat is now, and can be worked on again.
    expect(await runUseCase(reopenTrip, { tripId: closed.tripId }, staff)).toEqual({ note: null });
    expect(await tripRow(closed.tripId)).toMatchObject({ regionId: "connecticut" });
    expect(await eventsOf(closed.tripId, EVENT_TYPES.DETAILS_CHANGED)).toHaveLength(1);
    await runUseCase(
      updateTripDetails,
      { tripId: closed.tripId, boats: [{ tripBoatId: closed.tripBoatId, guestCount: 8 }] },
      staff
    );

    // Before, this was refused: the boat was in a different region from the trip.
    await runUseCase(
      updateTripDetails,
      { tripId: open.tripId, boats: [{ tripBoatId: open.tripBoatId, guestCount: 8 }] },
      staff
    );
    expect((await tripBoatsOf(open.tripId))[0].guestCount).toBe(8);
  });

  it("waits while a trip has another boat too", async () => {
    const { boatId } = await makeBoat();
    const window = tripWindow(42);
    const trip = await makeQuotedTrip(staff, boatId, { window });
    const { tripBoatId } = await runUseCase(
      addTripBoat,
      {
        tripId: trip.tripId,
        boat: { boatId: (await makeBoat()).boatId, ...window, guestCount: 4 },
      },
      staff
    );
    await expect(move(boatId, "connecticut")).rejects.toMatchObject({
      fieldErrors: { regionId: [expect.stringContaining(`KOS-${trip.number}`)] },
    });
    expect(await boatRow(boatId)).toMatchObject({ regionId: "miami" });
    expect(await tripRow(trip.tripId)).toMatchObject({ regionId: "miami" });

    await runUseCase(dropTripBoat, { tripBoatId, reason: "One boat is enough" }, staff);
    await move(boatId, "connecticut");
    expect(await tripRow(trip.tripId)).toMatchObject({ regionId: "connecticut" });
  });
});

describe("to a region on another clock", () => {
  it("is refused until its trips and blocks are sorted out; an imported calendar never holds it", async () => {
    const { boatId } = await makeBoat();
    const trip = await makeQuotedTrip(staff, boatId, { window: tripWindow(43) });
    const { blockId } = await runUseCase(
      addBlock,
      { boatId, kind: "MAINTENANCE", ...tripWindow(50) },
      staff
    );
    await inTransaction(async (tx) => {
      const [calendar] = await tx
        .insert(boatExternalCalendars)
        .values({ boatId, name: "Boatsetter", icalUrl: "https://calendar.test/m.ics" })
        .returning({ id: boatExternalCalendars.id });
      const imported = tripWindow(51);
      await tx.insert(boatExternalCalendarEvents).values({
        externalCalendarId: calendar.id,
        boatId,
        uid: "evt-1",
        startTime: imported.startsAt,
        endTime: imported.endsAt,
      });
    });

    await expect(move(boatId, "chicago")).rejects.toMatchObject({
      fieldErrors: { regionId: [expect.stringContaining(`KOS-${trip.number}`)] },
    });
    await runUseCase(markTripLost, { tripId: trip.tripId, reason: "PRICE" }, staff);
    await expect(move(boatId, "chicago")).rejects.toThrow("Remove these blocks first");
    expect(await boatRow(boatId)).toMatchObject({ regionId: "miami" });

    await runUseCase(removeBlock, { blockId }, staff);
    await move(boatId, "chicago");
    expect(await boatRow(boatId)).toMatchObject({ regionId: "chicago" });
    expect(await tripRow(trip.tripId)).toMatchObject({ regionId: "miami" });

    // Reopened, it stays on its own clock, and staff hear what to do.
    const { note } = await runUseCase(reopenTrip, { tripId: trip.tripId }, staff);
    expect(note).toContain("is in Chicago now, on another clock. Swap the boat");
    expect(await tripRow(trip.tripId)).toMatchObject({ stage: "REQUESTED", regionId: "miami" });
  });

  it("keeps the insurance's calendar day", async () => {
    const { boatId } = await makeBoat();
    await db
      .update(boats)
      .set({ regionId: "chicago", insuranceExpiry: endOfLocalDay("2028-01-31", CHICAGO) })
      .where(eq(boats.id, boatId));
    await move(boatId, "miami");
    expect(await boatRow(boatId)).toEqual({
      regionId: "miami",
      insuranceExpiry: endOfLocalDay("2028-01-31", MIAMI),
    });
  });
});

describe("a trip on the person pages", () => {
  it("is on the trip's clock, whatever region its boat is in", async () => {
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });
    const trip = await makeQuotedTrip(staff, boatId, { window: tripWindow(44) });
    const captain = await makeCaptain();
    await db
      .update(tripBoats)
      .set({
        captainUserId: captain.userId,
        // The owner's OK taken back, so the boat waits on them again.
        ownerConfirmedAt: null,
        ownerConfirmedByUserId: null,
        ownerAnsweredVia: null,
      })
      .where(eq(tripBoats.id, trip.tripBoatId));
    await refigure(trip.tripId);
    // As a boat moved before its trips went with it.
    await db.update(boats).set({ regionId: "chicago" }).where(eq(boats.id, boatId));

    const now = new Date();
    const later = new Date(now.getTime() + 90 * 86_400_000);
    expect(await listCrewWork(db, captain.userId, now, later)).toEqual([
      expect.objectContaining({ tripId: trip.tripId, timezone: MIAMI, as: "captain" }),
    ]);
    expect(await listOwnerWaiting(db, ownerAccountId, now)).toEqual([
      expect.objectContaining({ tripId: trip.tripId, timezone: MIAMI }),
    ]);
  });
});

describe("the Boats list's bulk move", () => {
  it("moves each boat that can go, and names the one that can't", async () => {
    const free = await makeBoat();
    const busy = await makeBoat();
    const there = await makeBoat();
    await db.update(boats).set({ regionId: "chicago" }).where(eq(boats.id, there.boatId));
    const trip = await makeQuotedTrip(staff, busy.boatId, { window: tripWindow(45) });

    const boatIds = [free.boatId, busy.boatId, there.boatId];
    expect(await setBoatsRegion({ boatIds, regionId: "chicago" })).toEqual({
      changed: 1,
      failed: [
        {
          boatId: busy.boatId,
          name: busy.name,
          error: expect.stringContaining(`KOS-${trip.number}`),
        },
      ],
    });
    const rows = await db
      .select({ id: boats.id, regionId: boats.regionId })
      .from(boats)
      .where(inArray(boats.id, boatIds));
    expect(new Map(rows.map((r) => [r.id, r.regionId]))).toEqual(
      new Map([
        [free.boatId, "chicago"],
        [busy.boatId, "miami"],
        [there.boatId, "chicago"],
      ])
    );
    const [kept] = await db
      .select({ regionId: trips.regionId })
      .from(trips)
      .where(eq(trips.id, trip.tripId));
    expect(kept.regionId).toBe("miami");
  });
});

describe("the Boats list's Put live", () => {
  it("puts the hidden boats with a rate, a region and a place on the site, and names the rest", async () => {
    const [ready, noRate, noRegion, listed] = [
      await makeBoat(),
      await makeBoat(),
      await makeBoat(),
      await makeBoat(),
    ];
    const boatIds = [ready, noRate, noRegion, listed].map((b) => b.boatId);
    await db
      .update(boats)
      .set({ active: false, locationLabel: "Test Marina" })
      .where(inArray(boats.id, boatIds));
    await db.update(boats).set({ regionId: null }).where(eq(boats.id, noRegion.boatId));
    await db.update(boats).set({ listingStatus: "IN_REVIEW" }).where(eq(boats.id, listed.boatId));
    await db.update(boatRates).set({ isActive: false }).where(eq(boatRates.boatId, noRate.boatId));

    const result = await putBoatsLive({ boatIds });
    expect(result.changed).toBe(1);
    expect(new Map(result.failed.map((f) => [f.boatId, f.error]))).toEqual(
      new Map([
        [noRate.boatId, "It has no rate. Add one, or put it live from its page."],
        [noRegion.boatId, "Set the boat's region before it goes live."],
        [listed.boatId, "Its owner listed it. Look it over on its page first."],
      ])
    );
    const live = await db
      .select({ id: boats.id })
      .from(boats)
      .where(and(inArray(boats.id, boatIds), eq(boats.active, true)));
    expect(live.map((b) => b.id)).toEqual([ready.boatId]);
  });
});
