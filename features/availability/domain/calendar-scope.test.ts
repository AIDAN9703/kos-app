import { describe, expect, it } from "vitest";
import { scopeGridItem as scopeWithId } from "./calendar-scope";
import { itemText, type GridItem } from "./fleet-calendar";

const TZ = "America/New_York";
const broker = { userId: "broker-1", viewAll: false };
const admin = { userId: "admin-1", viewAll: true };

function item(over: Partial<GridItem>): GridItem {
  return {
    id: "item-1",
    boatId: "boat-1",
    kind: "trip",
    startsAt: new Date("2026-11-21T15:00:00Z"),
    endsAt: new Date("2026-11-21T19:00:00Z"),
    tripId: "trip-1",
    tripRef: "KOS-1042",
    guestName: "Omar Haddad",
    busyKind: null,
    note: null,
    clash: false,
    ...over,
  };
}

const BUSY_ID = "busy-7";

const scopeGridItem = (i: GridItem, viewer: typeof broker, opens: ReadonlySet<string>) =>
  scopeWithId(i, viewer, opens, BUSY_ID);

/** Busy for the item's hours, and nothing else of it: not even its own id. */
function expectBusy(scoped: GridItem, from: GridItem): void {
  expect(scoped).toEqual({
    id: BUSY_ID,
    boatId: from.boatId,
    kind: "busy",
    startsAt: from.startsAt,
    endsAt: from.endsAt,
    tripId: null,
    tripRef: null,
    guestName: null,
    busyKind: null,
    note: null,
    clash: false,
  });
}

describe("scopeGridItem", () => {
  it("leaves a broker's own trip, and its hold, as they are", () => {
    const own = item({});
    expect(scopeGridItem(own, broker, new Set(["trip-1"]))).toBe(own);
    const held = item({ kind: "hold", busyKind: "QUOTE_HOLD", ownerAsked: true });
    expect(scopeGridItem(held, broker, new Set(["trip-1"]))).toBe(held);
  });

  it("shows anyone else's trip, or nobody's yet, as Busy: no guest, number, link or clash", () => {
    const theirs = item({ clash: true });
    const scoped = scopeGridItem(theirs, broker, new Set());
    expectBusy(scoped, theirs);
    expect(itemText(scoped, TZ)).toEqual({ title: "Busy", sub: "10a–2p", label: "Busy, 10a–2p" });
  });

  it("shows someone else's hold as Busy, not why it's held", () => {
    const hold = item({ kind: "hold", busyKind: "QUOTE_HOLD", ownerAsked: true });
    const scoped = scopeGridItem(hold, broker, new Set(["trip-2"]));
    expectBusy(scoped, hold);
    expect(JSON.stringify(itemText(scoped, TZ))).not.toMatch(/Omar|Owner asked|Quote sent|Held/);
  });

  it("shows a block and an imported event as Busy, without the note, the kind or the summary", () => {
    const block = item({
      kind: "block",
      tripId: null,
      tripRef: null,
      guestName: null,
      busyKind: "OWNER_USE",
      note: "Luke's family",
    });
    expectBusy(scopeGridItem(block, broker, new Set()), block);
    expect(itemText(scopeGridItem(block, broker, new Set()), TZ).title).toBe("Busy");
    const imported = item({
      kind: "import",
      tripId: null,
      tripRef: null,
      guestName: null,
      note: "Boatsetter: J. Smith",
      clash: true,
    });
    expectBusy(scopeGridItem(imported, broker, new Set()), imported);
  });

  it("shows a checkout still hidden (it has no trip to open) as Busy", () => {
    const checkout = item({ tripId: null, tripRef: null, guestName: null });
    expectBusy(scopeGridItem(checkout, broker, new Set()), checkout);
  });

  it("drops the hours from a Busy that covers whole days", () => {
    const weekend = item({
      kind: "block",
      tripId: null,
      busyKind: "MAINTENANCE",
      startsAt: new Date("2026-11-21T05:00:00Z"),
      endsAt: new Date("2026-11-23T05:00:00Z"),
    });
    expect(itemText(scopeGridItem(weekend, broker, new Set()), TZ)).toEqual({
      title: "Busy",
      sub: null,
      label: "Busy, Sat 12a–Mon 12a",
    });
  });

  it("shows an admin everything", () => {
    const theirs = item({ kind: "block", note: "Haul out" });
    expect(scopeGridItem(theirs, admin, new Set())).toBe(theirs);
    const trip = item({});
    expect(scopeGridItem(trip, admin, new Set())).toBe(trip);
  });
});
