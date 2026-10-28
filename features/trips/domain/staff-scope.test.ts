import { describe, expect, it } from "vitest";
import { openableTrips, staffMayOpen } from "./staff-scope";

const broker = { userId: "broker-1", viewAll: false };
const admin = { userId: "admin-1", viewAll: true };

describe("staffMayOpen", () => {
  it("lets a broker open their own trips and the unassigned ones", () => {
    expect(staffMayOpen("broker-1", broker)).toBe(true);
    expect(staffMayOpen(null, broker)).toBe(true);
  });

  it("keeps a broker out of a trip someone else is working", () => {
    expect(staffMayOpen("broker-2", broker)).toBe(false);
    expect(staffMayOpen("admin-1", broker)).toBe(false);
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

  it("keeps the broker's own and the unassigned", () => {
    expect(openableTrips(["mine", "free", "theirs", "gone"], staffOf, broker)).toEqual(new Set(["mine", "free"]));
  });

  it("never opens a trip it couldn't find, even for an admin", () => {
    expect(openableTrips(["theirs", "gone"], staffOf, admin)).toEqual(new Set(["theirs"]));
  });
});
