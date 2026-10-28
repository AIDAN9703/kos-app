import { describe, expect, it } from "vitest";
import { brokerChanges, type BrokerFields } from "./broker-changes";

const before: BrokerFields = {
  name: "Coastline Concierge",
  email: null,
  phone: null,
  isTeam: false,
  defaultCommissionBps: 1000,
  notes: null,
};

describe("brokerChanges", () => {
  it("is null when nothing changed", () => {
    expect(brokerChanges(before, {})).toBeNull();
    expect(brokerChanges(before, { defaultCommissionBps: 1000, isTeam: false, notes: null })).toBeNull();
  });

  it("names the rate before and after, and the team", () => {
    expect(brokerChanges(before, { defaultCommissionBps: 1250, isTeam: true })).toEqual({
      before: { defaultCommissionBps: 1000, isTeam: false },
      after: { defaultCommissionBps: 1250, isTeam: true },
      summary: "Broker changed on Coastline Concierge: rate 10% → 12.5%, now on the team",
    });
    expect(brokerChanges(before, { defaultCommissionBps: null })?.summary).toBe(
      "Broker changed on Coastline Concierge: rate cleared (was 10%)"
    );
    expect(brokerChanges({ ...before, defaultCommissionBps: null }, { defaultCommissionBps: 800 })?.summary).toBe(
      "Broker changed on Coastline Concierge: rate set to 8%"
    );
    expect(brokerChanges({ ...before, isTeam: true }, { isTeam: false })?.summary).toBe(
      "Broker changed on Coastline Concierge: now an outside broker"
    );
  });

  it("groups contact changes, and keeps the old values for the record", () => {
    const change = brokerChanges(before, { name: "Coastline", email: "hi@coastline.test", notes: "Prefers texts" });
    expect(change?.summary).toBe("Broker changed on Coastline Concierge: contact (name, email), notes");
    expect(change?.before).toEqual({ name: "Coastline Concierge", email: null, notes: null });
    expect(change?.after).toEqual({ name: "Coastline", email: "hi@coastline.test", notes: "Prefers texts" });
  });
});
