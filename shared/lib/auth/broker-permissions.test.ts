import { describe, expect, it } from "vitest";
import { rolesCan } from "./permissions";

/**
 * What the broker role may do at all (PORTALS 5.1, 8.3). Which rows (their
 * own and the unassigned) is the queries' job, tested against the database in
 * test/db/broker-portal.test.ts.
 */
describe("the broker role", () => {
  const broker = (request: Parameters<typeof rolesCan>[1]) => rolesCan(["broker"], request);

  it("works its own trips and leads, claims, confirms with owners and records payments", () => {
    expect(broker({ trip: ["view", "create", "edit", "price", "send", "claim", "confirm", "mark-lost"] })).toBe(true);
    expect(broker({ inquiry: ["view", "create", "edit", "claim"] })).toBe(true);
    expect(broker({ payment: ["record-manual"] })).toBe(true);
    expect(broker({ boat: ["view"] })).toBe(true);
  });

  it("sees its own commission only", () => {
    expect(broker({ commission: ["view-own"] })).toBe(true);
    expect(broker({ commission: ["view-all"] })).toBe(false);
    expect(broker({ commission: ["manage"] })).toBe(false);
  });

  it("never sees every trip, KOS keeps, owner pay or payouts", () => {
    expect(broker({ trip: ["view-all"] })).toBe(false);
    expect(broker({ inquiry: ["view-all"] })).toBe(false);
    expect(broker({ trip: ["view-economics"] })).toBe(false);
    expect(broker({ trip: ["owner-pay"] })).toBe(false);
    expect(broker({ payout: ["view"] })).toBe(false);
    expect(broker({ payout: ["manage"] })).toBe(false);
  });

  it("can't assign, refund, cancel paid trips, block boats, see owners or change settings", () => {
    expect(broker({ trip: ["assign"] })).toBe(false);
    expect(broker({ inquiry: ["assign"] })).toBe(false);
    expect(broker({ payment: ["refund"] })).toBe(false);
    expect(broker({ trip: ["cancel-paid"] })).toBe(false);
    expect(broker({ trip: ["pay-later"] })).toBe(false);
    expect(broker({ boat: ["block"] })).toBe(false);
    expect(broker({ boat: ["edit"] })).toBe(false);
    expect(broker({ owner: ["view"] })).toBe(false);
    expect(broker({ settings: ["edit"] })).toBe(false);
  });
});
