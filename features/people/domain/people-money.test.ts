import { describe, expect, it } from "vitest";
import type { BrokerPanelVM } from "@/features/commissions/commissions.types";
import { brokerInfoFor, brokerPanelFor, captainTripCost } from "./people-money";

describe("a captain's usual trip cost by permission", () => {
  it("is hidden, amount and all, without KOS's economics", () => {
    expect(captainTripCost(35_000, { see: false, edit: false })).toEqual({
      defaultTripCostCents: null,
      tripCost: "hidden",
    });
    // Even a role that could edit trips gets nothing without the economics.
    expect(captainTripCost(35_000, { see: false, edit: true }).defaultTripCostCents).toBeNull();
  });

  it("is read-only for a viewer who sees it but can't change it, and editable with both", () => {
    expect(captainTripCost(35_000, { see: true, edit: false })).toEqual({
      defaultTripCostCents: 35_000,
      tripCost: "read",
    });
    expect(captainTripCost(null, { see: true, edit: true })).toEqual({
      defaultTripCostCents: null,
      tripCost: "edit",
    });
  });
});

describe("a broker's numbers on People", () => {
  const info = {
    commissionBps: 1500,
    notEarning: null,
    owedCents: 12_000,
    paidThisYearCents: 7_500,
  };

  it("shows them with commission:view-all", () => {
    expect(brokerInfoFor(info, true)).toBe(info);
  });

  it("blanks the rate, owed and paid without it, and keeps why a record doesn't earn", () => {
    expect(brokerInfoFor({ ...info, notEarning: "team" as const }, false)).toEqual({
      commissionBps: null,
      notEarning: "team",
      owedCents: null,
      paidThisYearCents: null,
    });
  });
});

describe("the person page's Broker panel", () => {
  const panel: BrokerPanelVM = {
    brokerId: "b1",
    show: "earns",
    money: true,
    rateBps: 2000,
    zelleContact: "+13055550142",
    notEarning: null,
    totals: {
      estimateCents: 8_000,
      owedCents: 12_000,
      payableCents: 12_000,
      paidThisYearCents: 7_500,
    },
    owedCents: 20_000,
    owedLine: "$120.00 locked · $80.00 estimate",
    paidThisYearCents: 7_500,
    clientCount: 2,
    clients: [],
  };

  it("is as loaded with commission:view-all", () => {
    expect(brokerPanelFor(panel, true)).toBe(panel);
  });

  it("carries no rate, Zelle, owed or paid without it, and says they're hidden", () => {
    const hidden = brokerPanelFor(panel, false);
    expect(hidden).toEqual({
      ...panel,
      money: false,
      rateBps: null,
      zelleContact: null,
      totals: null,
      owedCents: null,
      owedLine: null,
      paidThisYearCents: null,
    });
    // Nothing with a dollar figure is left anywhere in what the page would send.
    expect(JSON.stringify(hidden)).not.toMatch(/\$|12000|20000|7500|2000/);
    expect(hidden).toMatchObject({ show: "earns", clientCount: 2 });
  });
});
