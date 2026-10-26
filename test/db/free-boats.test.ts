import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { boatExternalCalendarEvents, boatExternalCalendars } from "@/database/schema";
import { findFreeBoats, nextFreeStart, type FindInput } from "@/features/availability/domain/free-boats";
import { loadFindFacts } from "@/features/availability/queries/fleet.reads";
import { localDate, minutesAfterLocalMidnight } from "@/shared/domain/local-time";
import { inTransaction } from "@/shared/lib/use-case";
import { makeBoat, makeOwner, makeQuotedTrip, makeStaff, TERMS, TOTAL_CENTS, tripWindow } from "./setup";

const MIAMI = "America/New_York";

/**
 * Find a free boat (PORTALS 9.4, 9.5) on a real database: loadFindFacts reads
 * the boats, their busy rows and imported events, and findFreeBoats prices
 * the free ones and says why the others aren't. A quoted trip's hold and an
 * imported event both take a boat off the free list; the rest are priced
 * from their rate, with KOS keeps after the owner's net.
 */
describe("Find a free boat", () => {
  it("prices the free boats and greys in the held and the imported ones", async () => {
    const staff = await makeStaff();
    const { ownerAccountId } = await makeOwner();
    const held = await makeBoat({ ownerAccountId });
    const open = await makeBoat({ ownerAccountId });
    const fleet = await makeBoat();
    const imported = await makeBoat();
    const window = tripWindow(40);
    await makeQuotedTrip(staff.actor, held.boatId, { window });
    await inTransaction(async (tx) => {
      const [calendar] = await tx
        .insert(boatExternalCalendars)
        .values({ boatId: imported.boatId, name: "Boatsetter", icalUrl: "https://calendar.test/b.ics" })
        .returning({ id: boatExternalCalendars.id });
      await tx.insert(boatExternalCalendarEvents).values({
        externalCalendarId: calendar.id,
        boatId: imported.boatId,
        uid: "evt-1",
        summary: "Boatsetter",
        startTime: new Date(window.startsAt.getTime() + 3_600_000),
        endTime: new Date(window.endsAt.getTime() + 3_600_000),
      });
    });

    const date = localDate(window.startsAt, MIAMI);
    const startMinute = minutesAfterLocalMidnight(window.startsAt, MIAMI);
    const ids = [held.boatId, open.boatId, fleet.boatId, imported.boatId];
    const facts = await loadFindFacts(db, { onlyIds: ids, minSeats: 6 }, date);
    expect(facts.boats.map((b) => b.boatId).sort()).toEqual([...ids].sort());

    const input: FindInput = {
      ...facts,
      date,
      startMinute,
      length: 4,
      guests: 6,
      now: new Date(),
      serviceFeeBps: TERMS.serviceFeeBps,
      captainEstimateCents: null,
      detailed: true,
    };
    const { free, busy } = findFreeBoats(input);
    expect(free.map((f) => f.boat.boatId).sort()).toEqual([open.boatId, fleet.boatId].sort());
    const byId = Object.fromEntries(free.map((f) => [f.boat.boatId, f]));
    // $1,000 + 3.99%; the owner nets $700, KOS's own boat pays no owner.
    expect(byId[open.boatId].quote).toMatchObject({ allInCents: TOTAL_CENTS, ownerPayCents: 70_000, kosKeepsCents: 33_990 });
    expect(byId[open.boatId].approval).toBe("asks");
    expect(byId[fleet.boatId].quote).toMatchObject({ allInCents: TOTAL_CENTS, ownerPayCents: 0, kosKeepsCents: TOTAL_CENTS });
    expect(byId[fleet.boatId].approval).toBe("fleet");

    const reasons = Object.fromEntries(busy.map((b) => [b.boat.boatId, b.reason]));
    expect(reasons[held.boatId]).toMatch(/^Busy /);
    expect(reasons[imported.boatId]).toMatch(/^Boatsetter /);

    // The held boat is free again once its trip and 30-minute turnaround are over.
    const later = nextFreeStart({ ...input, boats: facts.boats.filter((b) => b.boatId === held.boatId) });
    expect(later).toEqual({ startMinute: startMinute + 270, freeCount: 1 });
  });

  it("leaves out boats too small for the group", async () => {
    const boat = await makeBoat();
    const date = localDate(tripWindow(40).startsAt, MIAMI);
    const facts = await loadFindFacts(db, { onlyIds: [boat.boatId], minSeats: 13 }, date);
    expect(facts.boats).toEqual([]);
  });
});
