import { describe, expect, it } from "vitest";
import { brokerChanges, type BrokerFields } from "./broker-changes";

const before: BrokerFields = {
  name: "Coastline Concierge",
  email: null,
  phone: null,
  defaultCommissionBps: 1000,
  zelleContact: null,
  notes: null,
  isActive: true,
};

describe("brokerChanges", () => {
  it("is null when nothing changed", () => {
    expect(brokerChanges(before, {})).toBeNull();
    expect(
      brokerChanges(before, { defaultCommissionBps: 1000, zelleContact: null, notes: null, isActive: true })
    ).toBeNull();
  });

  it("names the rate before and after", () => {
    expect(brokerChanges(before, { defaultCommissionBps: 1250 })).toEqual({
      before: { defaultCommissionBps: 1000 },
      after: { defaultCommissionBps: 1250 },
      summary: "Broker changed on Coastline Concierge: rate 10% → 12.5%",
    });
    expect(brokerChanges(before, { defaultCommissionBps: null })?.summary).toBe(
      "Broker changed on Coastline Concierge: rate cleared (was 10%)"
    );
    expect(brokerChanges({ ...before, defaultCommissionBps: null }, { defaultCommissionBps: 800 })?.summary).toBe(
      "Broker changed on Coastline Concierge: rate set to 8%"
    );
  });

  it("says the Zelle was set, changed or cleared, and keeps the values for the record", () => {
    const set = brokerChanges(before, { zelleContact: "+13055550142" });
    expect(set).toEqual({
      before: { zelleContact: null },
      after: { zelleContact: "+13055550142" },
      summary: "Broker changed on Coastline Concierge: Zelle set",
    });
    const on = { ...before, zelleContact: "+13055550142" };
    expect(brokerChanges(on, { zelleContact: "pay@coastline.test" })?.summary).toBe(
      "Broker changed on Coastline Concierge: Zelle changed"
    );
    expect(brokerChanges(on, { zelleContact: null })?.summary).toBe(
      "Broker changed on Coastline Concierge: Zelle cleared"
    );
  });

  it("says a record was deactivated or reactivated, first", () => {
    expect(brokerChanges(before, { isActive: false })).toEqual({
      before: { isActive: true },
      after: { isActive: false },
      summary: "Broker changed on Coastline Concierge: deactivated",
    });
    expect(brokerChanges({ ...before, isActive: false }, { isActive: true, defaultCommissionBps: 900 })?.summary).toBe(
      "Broker changed on Coastline Concierge: reactivated, rate 10% → 9%"
    );
  });

  it("groups contact changes, and keeps the old values for the record", () => {
    const change = brokerChanges(before, { name: "Coastline", email: "hi@coastline.test", notes: "Prefers texts" });
    expect(change?.summary).toBe("Broker changed on Coastline Concierge: contact (name, email), notes");
    expect(change?.before).toEqual({ name: "Coastline Concierge", email: null, notes: null });
    expect(change?.after).toEqual({ name: "Coastline", email: "hi@coastline.test", notes: "Prefers texts" });
  });
});
