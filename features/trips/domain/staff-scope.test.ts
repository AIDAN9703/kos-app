import { describe, expect, it } from "vitest";
import { mayChangeTrip, openableTrips, staffMayOpen } from "./staff-scope";

const broker = { userId: "broker-1", viewAll: false };
const admin = { userId: "admin-1", viewAll: true };

describe("staffMayOpen", () => {
  it("lets a broker open their own trips", () => {
    expect(staffMayOpen("broker-1", broker)).toBe(true);
  });

  it("keeps a broker out of a trip someone else is working, or nobody yet", () => {
    expect(staffMayOpen("broker-2", broker)).toBe(false);
    expect(staffMayOpen("admin-1", broker)).toBe(false);
    expect(staffMayOpen(null, broker)).toBe(false);
  });

  it("lets an admin open every trip", () => {
    expect(staffMayOpen("broker-2", admin)).toBe(true);
    expect(staffMayOpen(null, admin)).toBe(true);
  });
});

describe("openableTrips", () => {
  const staffOf = new Map<string, string | null>([
    ["mine", "broker-1"],
    ["free", null],
    ["theirs", "broker-2"],
  ]);

  it("keeps only the broker's own", () => {
    expect(openableTrips(["mine", "free", "theirs", "gone"], staffOf, broker)).toEqual(new Set(["mine"]));
  });

  it("never opens a trip it couldn't find, even for an admin", () => {
    expect(openableTrips(["theirs", "gone"], staffOf, admin)).toEqual(new Set(["theirs"]));
  });
});

describe("mayChangeTrip", () => {
  it("lets the broker change their own trip until it's booked", () => {
    expect(mayChangeTrip("REQUESTED", { canEdit: false, mine: true })).toBe(true);
    expect(mayChangeTrip("QUOTED", { canEdit: false, mine: true })).toBe(true);
    expect(mayChangeTrip("RESERVED", { canEdit: false, mine: true })).toBe(false);
    expect(mayChangeTrip("QUOTED", { canEdit: false, mine: false })).toBe(false);
  });

  it("lets the team change any trip at any stage", () => {
    expect(mayChangeTrip("CONFIRMED", { canEdit: true, mine: false })).toBe(true);
  });
});
