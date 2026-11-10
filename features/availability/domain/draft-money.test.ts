import { describe, expect, it } from "vitest";
import { draftEconomics } from "./draft-money";

describe("draftEconomics", () => {
  // PORTALS 8.1–8.2, KOS-1042 before it's saved.
  const lines = [
    { kind: "CHARTER" as const, amountCents: 276_000, kosCostCents: null },
    { kind: "CLEANING" as const, amountCents: 15_000, kosCostCents: null },
    { kind: "ADD_ON" as const, amountCents: 30_000, kosCostCents: 20_000 },
    { kind: "SERVICE_FEE" as const, amountCents: 12_808, kosCostCents: null },
  ];
  const boats = [{ ownerIsHouse: false, ownerPayCents: 240_000, captainCostCents: 25_000 }];

  it("works out KOS keeps as the saved trip would", () => {
    const e = draftEconomics({ lines, boats, serviceFeeBps: 399 });
    expect(e.grossCents).toBe(333_808);
    expect(e.kosKeepsCents).toBe(48_808);
    expect(e.keepsPercent).toBe("14.6%");
    expect(e.commissionCents).toBe(0);
    expect(e.stripeFeesCents).toBe(0);
    expect(e.lowMargin).toBe(false);
  });

  it("estimates the commission of the broker it goes to, at their rate of the trip price", () => {
    const e = draftEconomics({ lines, boats, serviceFeeBps: 399, brokerRateBps: 1000 });
    expect(e.kosKeepsCents).toBe(48_808);
    expect(e.commissionCents).toBe(33_381); // 10% of $3,338.08
    expect(e.commissionEstimated).toBe(true);
    expect(
      draftEconomics({ lines, boats, serviceFeeBps: 399, brokerRateBps: null }).commissionCents
    ).toBe(0);
  });

  it("pays a KOS fleet boat's owner nothing, whatever was typed", () => {
    const e = draftEconomics({
      lines,
      boats: [{ ownerIsHouse: true, ownerPayCents: 240_000, captainCostCents: 25_000 }],
      serviceFeeBps: 399,
    });
    expect(e.ownerPayCents).toBe(0);
    expect(e.kosKeepsCents).toBe(288_808);
    expect(e.commissionCents).toBe(0);
  });

  it("raises the amber line under 8%, and not on an empty draft", () => {
    const thin = draftEconomics({
      lines: [
        { kind: "CHARTER", amountCents: 138_000, kosCostCents: null },
        { kind: "SERVICE_FEE", amountCents: 5_506, kosCostCents: null },
      ],
      boats: [{ ownerIsHouse: false, ownerPayCents: 120_000, captainCostCents: 20_000 }],
      serviceFeeBps: 399,
    });
    expect(thin.kosKeepsCents).toBe(3_506);
    expect(thin.lowMargin).toBe(true);
    const empty = draftEconomics({ lines: [], boats: [], serviceFeeBps: 399 });
    expect(empty.lowMargin).toBe(false);
    expect(empty.keepsPercent).toBeNull();
  });
});
