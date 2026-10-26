import { describe, expect, it } from "vitest";
import type { CalendarItem } from "@/features/trips/board.types";
import { clashingItemIds } from "./import-clash";

function item(p: Partial<CalendarItem> & Pick<CalendarItem, "id" | "startsAt" | "endsAt">): CalendarItem {
  return {
    kind: "TRIP",
    tripId: "t-1",
    tripRef: "KOS-1001",
    boatId: "boat-1",
    boatName: "Lady K",
    stage: "RESERVED",
    busyKind: "TRIP",
    label: "KOS-1001 · Maria Lopez",
    ...p,
  };
}

describe("clashingItemIds", () => {
  const trip = item({ id: "tb-1", startsAt: new Date("2026-10-05T14:00:00Z"), endsAt: new Date("2026-10-05T18:00:00Z") });
  const imported = item({
    id: "ev-1",
    kind: "IMPORTED",
    tripId: null,
    tripRef: null,
    stage: null,
    busyKind: null,
    label: "Booked elsewhere",
    startsAt: new Date("2026-10-05T18:30:00Z"),
    endsAt: new Date("2026-10-05T20:00:00Z"),
  });
  const other = item({ id: "tb-2", startsAt: new Date("2026-10-06T14:00:00Z"), endsAt: new Date("2026-10-06T18:00:00Z") });
  const busy = [{ tripBoatId: "tb-1", busyUntil: new Date("2026-10-05T19:00:00Z") }];
  const imports = [{ boatId: "boat-1", startsAt: imported.startsAt, endsAt: imported.endsAt }];

  it("marks the imported event and the trip whose turnaround it overlaps", () => {
    const ids = clashingItemIds({ trips: [trip, imported, other], busy, imports });
    expect([...ids].sort()).toEqual(["ev-1", "tb-1"]);
  });

  it("never marks a completed trip, a block, or anything without imports", () => {
    const done = { ...trip, stage: "COMPLETED" as const };
    const block = item({ ...trip, id: "bl-1", kind: "BLOCK", tripId: null, stage: null, busyKind: "MAINTENANCE" });
    expect([...clashingItemIds({ trips: [done, block], busy, imports })]).toEqual([]);
    expect(clashingItemIds({ trips: [trip, imported], busy, imports: [] }).size).toBe(0);
  });

  it("uses the trip's own end when it has no busy row", () => {
    const ids = clashingItemIds({ trips: [trip], busy: [], imports });
    expect(ids.size).toBe(0);
  });
});
