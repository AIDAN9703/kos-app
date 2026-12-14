import { describe, expect, it } from "vitest";
import { rolesCan } from "./permissions";

/**
 * What the broker role may do at all (PORTALS 5.1, 8.3): an outside broker
 * quoting for their own clients. Which rows (their own only) is the queries'
 * and the doors' job, tested against the database in test/db/broker-doors.test.ts.
 */
describe("the broker role", () => {
  const broker = (request: Parameters<typeof rolesCan>[1]) => rolesCan(["broker"], request);

  it("adds leads and trips, prices them, changes them until booked and sends the quote", () => {
    expect(broker({ trip: ["view", "create", "draft", "price", "send"] })).toBe(true);
    expect(broker({ inquiry: ["view", "create", "edit"] })).toBe(true);
    expect(broker({ customer: ["view", "edit"] })).toBe(true);
    expect(broker({ boat: ["view"] })).toBe(true);
  });

  it("sees its own commission only", () => {
    expect(broker({ commission: ["view-own"] })).toBe(true);
    expect(broker({ commission: ["view-all"] })).toBe(false);
    expect(broker({ commission: ["manage"] })).toBe(false);
  });

  it("never sees every trip, lead or guest, KOS keeps, owner pay or payouts", () => {
    expect(broker({ trip: ["view-all"] })).toBe(false);
    expect(broker({ inquiry: ["view-all"] })).toBe(false);
    expect(broker({ customer: ["view-all"] })).toBe(false);
    expect(broker({ trip: ["view-economics"] })).toBe(false);
    expect(broker({ trip: ["owner-pay"] })).toBe(false);
    expect(broker({ payout: ["view"] })).toBe(false);
    expect(broker({ payout: ["manage"] })).toBe(false);
    expect(broker({ company: ["view"] })).toBe(false);
  });

  it("leaves the team's jobs to the team: claiming, confirming, captains, closing, money, discounts", () => {
    for (const action of [
      "edit",
      "claim",
      "assign",
      "confirm",
      "mark-lost",
      "cancel-paid",
      "discount",
      "pay-later",
      "set-schedule",
    ] as const) {
      expect(broker({ trip: [action] }), action).toBe(false);
    }
    expect(broker({ inquiry: ["claim"] })).toBe(false);
    expect(broker({ inquiry: ["assign"] })).toBe(false);
    expect(broker({ payment: ["record-manual"] })).toBe(false);
    expect(broker({ payment: ["correct"] })).toBe(false);
    expect(broker({ payment: ["refund"] })).toBe(false);
  });

  it("can't block or change boats, see owners or change settings", () => {
    expect(broker({ boat: ["block"] })).toBe(false);
    expect(broker({ boat: ["edit"] })).toBe(false);
    expect(broker({ owner: ["view"] })).toBe(false);
    expect(broker({ settings: ["edit"] })).toBe(false);
  });
});
