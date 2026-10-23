import { describe, expect, it } from "vitest";
import type { CalendarItem } from "@/features/trips/board.types";
import { gridQueryRange, monthGridDays, resolveMonth, shiftMonth, weekGridDays } from "./calendar-days";
import { chipsByDay, clashingItemIds, type CalendarData } from "./calendar-model";

const MIAMI = "America/New_York";
const ATHENS = "Europe/Athens";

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

function data(trips: CalendarItem[], extra: Partial<CalendarData> = {}): CalendarData {
  return { trips, busy: [], imports: [], timezones: { "boat-1": MIAMI, "boat-2": ATHENS }, ...extra };
}

describe("calendar days", () => {
  it("draws whole weeks around a month, Sunday first", () => {
    const days = monthGridDays("2026-10");
    expect(days[0]).toBe("2026-09-27");
    expect(days[days.length - 1]).toBe("2026-10-31");
    expect(days.length % 7).toBe(0);
  });

  it("falls back to this month for a mangled ?month=", () => {
    const now = new Date("2026-10-22T15:00:00Z");
    expect(resolveMonth("2026-13", now)).toBe("2026-10");
    expect(resolveMonth("2027-02", now)).toBe("2027-02");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
  });

  it("starts two weeks at this week's Sunday, company time", () => {
    const days = weekGridDays(new Date("2026-10-22T15:00:00Z"), 2);
    expect(days).toHaveLength(14);
    expect(days[0]).toBe("2026-10-18");
  });

  it("loads a day of slack either side", () => {
    const range = gridQueryRange(["2026-10-18", "2026-10-31"]);
    expect(range.from.toISOString()).toBe("2026-10-17T00:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-11-02T00:00:00.000Z");
  });
});

describe("chipsByDay", () => {
  const days = monthGridDays("2026-10");

  it("puts a trip on its boat's local day, not UTC's", () => {
    // 9 PM in Miami on the 23rd is already the 24th in UTC.
    const late = item({ id: "tb-1", startsAt: new Date("2026-10-24T01:00:00Z"), endsAt: new Date("2026-10-24T03:00:00Z") });
    const map = chipsByDay(data([late]), days);
    expect(map.get("2026-10-23")?.map((c) => c.time)).toEqual(["9p"]);
    expect(map.get("2026-10-24")).toBeUndefined();
  });

  it("spreads a long block over each day it covers, ending at midnight on the last", () => {
    const block = item({
      id: "b-1",
      kind: "BLOCK",
      tripId: null,
      tripRef: null,
      stage: null,
      busyKind: "MAINTENANCE",
      boatId: "boat-2",
      label: "Maintenance",
      // Midnight Oct 10 to midnight Oct 13, Athens time.
      startsAt: new Date("2026-10-09T21:00:00Z"),
      endsAt: new Date("2026-10-12T21:00:00Z"),
    });
    const map = chipsByDay(data([block]), days);
    expect(map.get("2026-10-10")?.[0]?.time).toBe("From 12a");
    expect(map.get("2026-10-11")?.[0]?.time).toBe("All day");
    expect(map.get("2026-10-12")?.[0]?.time).toBe("Until 12a");
    expect(map.get("2026-10-13")).toBeUndefined();
    expect(map.get("2026-10-10")?.[0]?.href).toBe("/admin/boats/boat-2/calendar");
  });

  it("tones trips by stage and holds apart, and leaves a checkout without a link", () => {
    const at = { startsAt: new Date("2026-10-05T14:00:00Z"), endsAt: new Date("2026-10-05T18:00:00Z") };
    const map = chipsByDay(
      data([
        item({ id: "a", ...at }),
        item({ id: "b", ...at, stage: "COMPLETED" }),
        item({ id: "c", ...at, kind: "HOLD", stage: "QUOTED", busyKind: "QUOTE_HOLD" }),
        item({ id: "d", ...at, kind: "HOLD", tripId: null, tripRef: null, stage: null, label: "Checkout in progress" }),
      ]),
      days
    );
    const chips = map.get("2026-10-05") ?? [];
    expect(chips.map((c) => c.tone)).toEqual(["booked", "completed", "hold", "hold"]);
    expect(chips[0].href).toBe("/admin/trips/t-1");
    expect(chips[3].href).toBeNull();
  });
});

describe("clashingItemIds", () => {
  it("marks the imported event and the trip whose turnaround it overlaps", () => {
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
    const ids = clashingItemIds(
      data([trip, imported, other], {
        busy: [
          {
            id: "bt-1",
            boatId: "boat-1",
            kind: "TRIP",
            tripBoatId: "tb-1",
            startsAt: trip.startsAt,
            endsAt: trip.endsAt,
            busyUntil: new Date("2026-10-05T19:00:00Z"),
            expiresAt: null,
            note: null,
          } as CalendarData["busy"][number],
        ],
        imports: [{ boatId: "boat-1", uid: "x", summary: null, startsAt: imported.startsAt, endsAt: imported.endsAt }],
      })
    );
    expect([...ids].sort()).toEqual(["ev-1", "tb-1"]);
  });
});
