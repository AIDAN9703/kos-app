import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { financialStatement } from "../domain/financials";
import type { FinancialsVM } from "../money.types";
import type { SailTotals } from "../queries/finance.reads";
import { FinancialsTab } from "./FinancialsTab";

// The entries panel's actions reach the database; with no company block they never render.
vi.mock("../money.actions", () => ({}));

const ZERO: SailTotals = {
  trips: 0,
  cancelledTrips: 0,
  bookedCents: 0,
  keptCents: 0,
  grossCents: 0,
  taxCents: 0,
  ownerPayCents: 0,
  captainCostCents: 0,
  addOnCostCents: 0,
  tripCostCents: 0,
  kosKeepsCents: 0,
  commissionCents: 0,
  commissionEstimated: false,
  stripeFeesCents: 0,
  kosNetCents: 0,
  paidCents: 0,
  balanceCents: 0,
};

/** A month with no trips sailing, two trips booked by phone, and money held right now. */
const data = (o: Partial<FinancialsVM> = {}): FinancialsVM => ({
  period: { kind: "month", month: "2026-11" },
  regionId: null,
  regions: [],
  behind: 0,
  statement: financialStatement(ZERO, [], []),
  company: null,
  breakdown: { grain: "trip", trips: [] },
  cash: { receivedCents: 0, refundedCents: 0, lostDisputeCents: 0, netCents: 0 },
  sources: {
    total: 2,
    totalGrossCents: 0,
    rows: [{ source: "PHONE", count: 2, grossCents: 0, share: 1, grossShare: 0 }],
  },
  brokers: [],
  boats: [],
  now: {
    guestsOweCents: 50_000,
    heldCents: 0,
    sentToOwnersCents: 0,
    onHandCents: 0,
    noBoatTrips: 0,
    noBoatCents: 0,
    owners: [{ ownerAccountId: "o-1", name: "Palm Key", owedNowCents: 10_000, toSailCents: 0 }],
  },
  ...o,
});

const html = (vm: FinancialsVM) => renderToStaticMarkup(<FinancialsTab data={vm} />);

describe("FinancialsTab", () => {
  it("shows what's held right now only under All regions, since it's every region's", () => {
    expect(html(data())).toContain("Right now");
    expect(html(data())).toContain("Owed to owners");
    const miami = html(data({ regionId: "miami", now: null }));
    expect(miami).not.toContain("Right now");
    expect(miami).not.toContain("Owed to owners");
  });

  it("doesn't link a source's count to Trips, whose lists don't go by the day booked", () => {
    const page = html(data());
    expect(page).toContain("Booked in November 2026 · 2");
    expect(page).not.toContain("/admin/trips?");
  });

  it("says trips are being recalculated inside the empty period's panel", () => {
    const page = html(data({ behind: 2 }));
    expect(page).toMatch(
      /<section[^>]*><div[^>]*><h2[^>]*>No trips sail in November 2026<\/h2><\/div><p[^>]*>2 trips are being recalculated/
    );
  });
});
