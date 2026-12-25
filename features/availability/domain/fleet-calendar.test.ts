import { describe, expect, it } from "vitest";
import {
  dayHeading,
  gridDays,
  gridReadRange,
  gridTitle,
  isWeekend,
  itemText,
  layoutRow,
  shiftGrid,
  type GridItem,
} from "./fleet-calendar";

const MIAMI = "America/New_York";
const ATHENS = "Europe/Athens";

function item(p: Partial<GridItem> & Pick<GridItem, "id" | "startsAt" | "endsAt">): GridItem {
  return {
    boatId: "kismet",
    kind: "trip",
    tripId: "t-1",
    tripRef: "KOS-1042",
    guestName: "Maria Alvarez",
    busyKind: "TRIP",
    note: null,
    clash: false,
    ...p,
  };
}

describe("the grid's days", () => {
  it("shows 14 days, a week, or the month", () => {
    const fourteen = gridDays("2026-11-05", "14");
    expect(fourteen).toHaveLength(14);
    expect(fourteen[13]).toBe("2026-11-18");
    expect(gridDays("2026-11-05", "week")).toHaveLength(7);
    const month = gridDays("2026-02-17", "month");
    expect(month[0]).toBe("2026-02-01");
    expect(month).toHaveLength(28);
    expect(gridDays("2026-12-09", "month")[30]).toBe("2026-12-31");
  });

  it("steps a range back and on, a month at a time on Month", () => {
    expect(shiftGrid("2026-11-05", "14", 1)).toBe("2026-11-19");
    expect(shiftGrid("2026-11-05", "week", -1)).toBe("2026-10-29");
    expect(shiftGrid("2026-12-20", "month", 1)).toBe("2027-01-01");
    expect(shiftGrid("2026-01-20", "month", -1)).toBe("2025-12-01");
  });

  it("titles the range", () => {
    expect(gridTitle(gridDays("2026-11-05", "14"), "14")).toBe("Nov 5 – Nov 18");
    expect(gridTitle(gridDays("2026-11-05", "month"), "month")).toBe("November 2026");
  });

  it("reads a day of slack either side", () => {
    const range = gridReadRange(["2026-11-05", "2026-11-18"]);
    expect(range.from.toISOString()).toBe("2026-11-04T00:00:00.000Z");
    expect(range.to.toISOString()).toBe("2026-11-20T00:00:00.000Z");
  });

  it("heads today as Today and knows the weekend", () => {
    expect(dayHeading("2026-11-05", "2026-11-05")).toEqual({ top: "Today", bottom: "Nov 5" });
    expect(dayHeading("2026-11-07", "2026-11-05")).toEqual({ top: "Sat", bottom: "Nov 7" });
    expect(isWeekend("2026-11-07")).toBe(true);
    expect(isWeekend("2026-11-08")).toBe(true);
    expect(isWeekend("2026-11-09")).toBe(false);
  });
});

describe("layoutRow", () => {
  const days = gridDays("2026-11-05", "14");

  it("puts a trip on its boat's local day, not UTC's", () => {
    // 9 PM in Miami on the 6th is already the 7th in UTC.
    const late = item({ id: "a", startsAt: new Date("2026-11-07T02:00:00Z"), endsAt: new Date("2026-11-07T04:00:00Z") });
    const { placed, busyDays } = layoutRow([late], days, MIAMI);
    expect(placed[0]).toMatchObject({ first: 1, span: 1, lane: 0, title: "9p–11p", sub: "Maria" });
    expect(busyDays.slice(0, 3)).toEqual([false, true, false]);
  });

  it("spans a block over its days, ending at midnight on the last, without a time", () => {
    const block = item({
      id: "b",
      kind: "block",
      tripId: null,
      tripRef: null,
      guestName: null,
      busyKind: "MAINTENANCE",
      note: "Engine service",
      // Midnight Nov 16 to midnight Nov 19, Athens time.
      startsAt: new Date("2026-11-15T22:00:00Z"),
      endsAt: new Date("2026-11-18T22:00:00Z"),
    });
    const { placed } = layoutRow([block], days, ATHENS);
    expect(placed[0]).toMatchObject({ first: 11, span: 3, title: "Engine service", sub: null });
  });

  it("clips what runs off either end, and drops what's outside", () => {
    const before = item({ id: "c", startsAt: new Date("2026-11-03T15:00:00Z"), endsAt: new Date("2026-11-06T15:00:00Z") });
    const after = item({ id: "d", startsAt: new Date("2026-11-25T15:00:00Z"), endsAt: new Date("2026-11-25T19:00:00Z") });
    const { placed } = layoutRow([before, after], days, MIAMI);
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ first: 0, span: 2, title: "Tue 10a–Fri 10a" });
  });

  it("stacks items that share a day in lanes, reusing a lane once it's free", () => {
    const morning = item({ id: "e", startsAt: new Date("2026-11-07T15:00:00Z"), endsAt: new Date("2026-11-07T19:00:00Z") });
    const evening = item({ id: "f", startsAt: new Date("2026-11-07T22:00:00Z"), endsAt: new Date("2026-11-08T01:00:00Z") });
    const next = item({ id: "g", startsAt: new Date("2026-11-08T15:00:00Z"), endsAt: new Date("2026-11-08T19:00:00Z") });
    const { placed, lanes } = layoutRow([next, evening, morning], days, MIAMI);
    expect(lanes).toBe(2);
    expect(placed.map((p) => [p.item.id, p.lane])).toEqual([
      ["e", 0],
      ["f", 1],
      ["g", 0],
    ]);
  });

  it("has one lane when the row is empty", () => {
    expect(layoutRow([], days, MIAMI)).toEqual({ placed: [], lanes: 1, busyDays: days.map(() => false) });
  });
});

describe("itemText", () => {
  const at = { startsAt: new Date("2026-11-07T15:00:00Z"), endsAt: new Date("2026-11-07T19:00:00Z") };

  it("reads a trip as its time and the guest's first name", () => {
    expect(itemText(item({ id: "a", ...at }), MIAMI)).toEqual({
      title: "10a–2p",
      sub: "Maria",
      label: "KOS-1042 · Maria Alvarez, 10a–2p",
    });
    expect(itemText(item({ id: "b", ...at, tripId: null, tripRef: null, guestName: null }), MIAMI).sub).toBe("Checkout");
  });

  it("names the clock of a boat that isn't on the team's", () => {
    expect(itemText(item({ id: "a", ...at }), "America/Chicago").label).toBe("KOS-1042 · Maria Alvarez, 9a–1p CST");
  });

  it("reads a hold as who it's held for and why", () => {
    const hold = item({ id: "h", ...at, kind: "hold", busyKind: "QUOTE_HOLD", guestName: "Omar Haddad", clash: true });
    expect(itemText(hold, MIAMI)).toEqual({
      title: "Held for Omar",
      sub: "Quote sent",
      label: "Held for Omar · Quote sent, 10a–2p · clashes with an imported calendar",
    });
    expect(itemText({ ...hold, guestName: null, busyKind: "TRIP" }, MIAMI).title).toBe("Held");
  });

  it("reads a hold while the owner is asked as Owner asked, not Quote sent (PORTALS 7.5)", () => {
    const hold = item({ id: "h", ...at, kind: "hold", busyKind: "QUOTE_HOLD", guestName: "Omar Haddad", ownerAsked: true });
    expect(itemText(hold, MIAMI)).toEqual({
      title: "Held for Omar",
      sub: "Owner asked",
      label: "Held for Omar · Owner asked, 10a–2p",
    });
  });

  it("reads a block by its note or kind, and an import by its summary", () => {
    const block = item({ id: "k", ...at, kind: "block", tripId: null, busyKind: "OWNER_USE" });
    expect(itemText(block, MIAMI)).toMatchObject({ title: "Owner using it", sub: "10a–2p" });
    const imported = item({ id: "i", ...at, kind: "import", tripId: null, busyKind: null, note: "Boatsetter" });
    expect(itemText(imported, MIAMI)).toMatchObject({ title: "Boatsetter", sub: "10a–2p" });
    expect(itemText({ ...imported, note: null }, MIAMI).title).toBe("Imported");
  });
});
