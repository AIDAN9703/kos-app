import { describe, expect, it } from "vitest";
import { scopeGridItem } from "./calendar-scope";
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

describe("scopeGridItem", () => {
  it("leaves a broker's own trip as it is", () => {
    const own = item({});
    expect(scopeGridItem(own, broker, new Set(["trip-1"]))).toBe(own);
  });

  it("shows anyone else's trip, or nobody's yet, as Booked, with no guest, number or link", () => {
    const scoped = scopeGridItem(item({}), broker, new Set());
    expect(scoped).toMatchObject({ tripId: null, tripRef: null, guestName: null, notYours: true });
    expect(itemText(scoped, TZ)).toEqual({ title: "10a–2p", sub: "Booked", label: "Booked, 10a–2p" });
  });

  it("shows someone else's hold as Held, without the guest's name", () => {
    const scoped = scopeGridItem(item({ kind: "hold", busyKind: "QUOTE_HOLD" }), broker, new Set());
    expect(itemText(scoped, TZ).title).toBe("Held");
    expect(itemText(scoped, TZ).label).not.toContain("Omar");
  });

  it("drops block notes and imported summaries for a broker", () => {
    const block = scopeGridItem(
      item({ kind: "block", tripId: null, tripRef: null, guestName: null, busyKind: "OWNER_USE", note: "Luke's family" }),
      broker,
      new Set()
    );
    expect(block.note).toBeNull();
    expect(itemText(block, TZ).title).not.toContain("Luke");
    const imported = scopeGridItem(
      item({ kind: "import", tripId: null, tripRef: null, guestName: null, note: "Boatsetter: J. Smith" }),
      broker,
      new Set()
    );
    expect(itemText(imported, TZ).title).toBe("Imported");
  });

  it("keeps a hidden checkout as it is (it has no trip to open)", () => {
    const checkout = item({ tripId: null, tripRef: null, guestName: null });
    expect(scopeGridItem(checkout, broker, new Set())).toBe(checkout);
  });

  it("shows an admin everything", () => {
    const theirs = item({ kind: "block", note: "Haul out" });
    expect(scopeGridItem(theirs, admin, new Set())).toBe(theirs);
    const trip = item({});
    expect(scopeGridItem(trip, admin, new Set())).toBe(trip);
  });
});
