import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import type { DraftLine } from "../domain/pricing";
import type { TripLineRow } from "../trip.types";

const m = vi.hoisted(() => ({
  logEvent: vi.fn(),
  settleTripBoatPayoutFlow: vi.fn(),
  updateTripBoat: vi.fn(),
  getLines: vi.fn(),
  replacePricedLines: vi.fn(),
  loadPayoutHoldFacts: vi.fn(),
  cancelCheckouts: vi.fn(),
  getAddOnPrices: vi.fn(),
}));

vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/owner-payouts/use-cases/settle-trip-boat-payout.flow", () => ({
  settleTripBoatPayoutFlow: m.settleTripBoatPayoutFlow,
}));
vi.mock("../queries/trip-boats.reads", () => ({
  getBoatRuleFacts: vi.fn(),
  getTripBoats: vi.fn(),
}));
vi.mock("../queries/trip-boats.writes", () => ({ updateTripBoat: m.updateTripBoat }));
vi.mock("../queries/trip-lines.reads", () => ({
  getAddOnPrices: m.getAddOnPrices,
  getLines: m.getLines,
}));
vi.mock("../queries/trip-lines.writes", () => ({ replacePricedLines: m.replacePricedLines }));
vi.mock("../queries/trip-money.reads", () => ({ loadPayoutHoldFacts: m.loadPayoutHoldFacts }));
vi.mock("./trip-helpers", () => ({
  actorUserId: (ctx: Ctx) => (ctx.actor.kind === "STAFF" ? ctx.actor.userId : null),
  cancelCheckouts: m.cancelCheckouts,
}));

const { checkDiscount, resolveAddOns, writeOwnerPay, writePricedLines } = await import(
  "./trip-pricing"
);
const { AccessDenied, RuleError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-10-22T15:00:00Z");
const BROKER = { kind: "STAFF", userId: "broker-1", roles: ["broker"] } as const;
const ADMIN = { kind: "STAFF", userId: "admin-1", roles: ["admin"] } as const;

function harness(actor: Ctx["actor"]) {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = { tx: {} as Ctx["tx"], actor, now: NOW, after: (e) => void effects.push(e) };
  return { ctx, effects };
}

function draft(
  kind: DraftLine["kind"],
  unitCents: number,
  tripBoatId: string | null = null
): DraftLine {
  return {
    kind,
    label: kind,
    quantity: 1,
    unitCents,
    tripBoatId,
    addOnId: null,
    kosCostCents: null,
    vendor: null,
    rateId: null,
    sortOrder: 0,
  };
}

function row(kind: TripLineRow["kind"], amountCents: number): TripLineRow {
  return {
    ...draft(kind === "REFUND_CREDIT" ? "OTHER" : kind, amountCents),
    kind,
    amountCents,
    id: `line-${kind}-${amountCents}`,
    tripId: "trip-1",
    refundId: null,
    createdByUserId: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.logEvent.mockResolvedValue("event-1");
  m.getLines.mockResolvedValue([]);
  m.replacePricedLines.mockResolvedValue({ before: [], after: [] });
  m.loadPayoutHoldFacts.mockResolvedValue(new Map());
});

describe("checkDiscount", () => {
  // The team gave 15% off a 200k charter: 30k.
  const given = [row("CHARTER", 200_000), row("DISCOUNT", -30_000)];

  it("is nothing to check without a discount", () => {
    expect(checkDiscount(harness(BROKER).ctx, [], [draft("CHARTER", 100_000)])).toBeNull();
  });

  it("leaves any discount to the team", () => {
    const next = [draft("CHARTER", 100_000), draft("DISCOUNT", -1)];
    expect(() => checkDiscount(harness(BROKER).ctx, [], next)).toThrow(
      "Only the KOS team can give a discount."
    );
    expect(checkDiscount(harness(ADMIN).ctx, [], next)).toEqual({
      discountBps: 0,
      allowedBy: "admin",
    });
  });

  it("lets a broker reprice around the team's discount while its share doesn't grow", () => {
    const next = [draft("CHARTER", 200_000), draft("ADD_ON", 20_000), draft("DISCOUNT", -30_000)];
    expect(checkDiscount(harness(BROKER).ctx, given, next)).toEqual({
      allowedBy: "kept",
      discountBps: 1364,
    });
  });

  it("refuses a broker the same amount off a smaller base (a cheaper boat, a dropped boat)", () => {
    const cheaper = [draft("CHARTER", 100_000), draft("DISCOUNT", -30_000)];
    expect(() => checkDiscount(harness(BROKER).ctx, given, cheaper)).toThrow(AccessDenied);
    expect(checkDiscount(harness(ADMIN).ctx, given, cheaper)).toMatchObject({
      allowedBy: "admin",
      discountBps: 3000,
    });
  });

  it("ignores refund credits in the share it started from", () => {
    const was = [...given, row("REFUND_CREDIT", -50_000)];
    const next = [draft("CHARTER", 200_000), draft("DISCOUNT", -30_000)];
    expect(checkDiscount(harness(BROKER).ctx, was, next)).toMatchObject({ allowedBy: "kept" });
  });
});

describe("resolveAddOns", () => {
  // resolveAddOns reads only each boat's ids.
  const boats = [{ row: { id: "tb1", boatId: "boat-1" } }] as unknown as Parameters<
    typeof resolveAddOns
  >[2];
  const champagne = {
    addOnId: "addon-1",
    name: "Champagne",
    priceCents: 15_000,
    costCents: 9_000,
    complimentary: false,
    offered: true,
    active: true,
    vendor: null,
  };
  const pick = (unitCents?: number) => ({
    tripBoatId: "tb1",
    addOnId: "addon-1",
    quantity: 1,
    ...(unitCents === undefined ? {} : { unitCents }),
  });

  beforeEach(() => {
    m.getAddOnPrices.mockResolvedValue(new Map([["boat-1:addon-1", champagne]]));
  });

  it("prices a broker's add-on from the catalog, or higher", async () => {
    const { ctx } = harness(BROKER);
    const [listed] = await resolveAddOns(ctx, [pick()], boats, "staff");
    expect(listed).toMatchObject({ label: "Champagne", unitCents: 15_000, kosCostCents: 9_000 });
    const [higher] = await resolveAddOns(ctx, [pick(20_000)], boats, "staff");
    expect(higher.unitCents).toBe(20_000);
  });

  it("refuses a broker an add-on under its price, and lets the team go lower", async () => {
    await expect(
      resolveAddOns(harness(BROKER).ctx, [pick(10_000)], boats, "staff")
    ).rejects.toThrow(RuleError);
    const [lower] = await resolveAddOns(harness(ADMIN).ctx, [pick(10_000)], boats, "staff");
    expect(lower.unitCents).toBe(10_000);
  });

  it("lets a broker keep an add-on the trip has at its price, but no more of it", async () => {
    // The team gave it at $100, under the catalog's $150.
    const current = [
      {
        kind: "ADD_ON",
        addOnId: "addon-1",
        tripBoatId: "tb1",
        unitCents: 10_000,
        quantity: 2,
      },
    ] as unknown as Parameters<typeof resolveAddOns>[4];
    const { ctx } = harness(BROKER);
    const [kept] = await resolveAddOns(ctx, [pick(10_000)], boats, "staff", current);
    expect(kept.unitCents).toBe(10_000);
    await expect(
      resolveAddOns(ctx, [{ ...pick(10_000), quantity: 3 }], boats, "staff", current)
    ).rejects.toThrow(RuleError);
    await expect(resolveAddOns(ctx, [pick(9_000)], boats, "staff", current)).rejects.toThrow(
      RuleError
    );
  });

  it("lets a broker price a one-off as they like", async () => {
    const [oneOff] = await resolveAddOns(
      harness(BROKER).ctx,
      [{ tripBoatId: null, addOnId: null, label: "Balloons", quantity: 1, unitCents: 0 }],
      boats,
      "staff"
    );
    expect(oneOff).toMatchObject({ label: "Balloons", unitCents: 0 });
  });
});

describe("writePricedLines", () => {
  it("checks the discount against the lines it started from, and logs it", async () => {
    const { ctx } = harness(ADMIN);
    m.getLines.mockResolvedValue([row("CHARTER", 100_000)]);
    await writePricedLines(ctx, { id: "trip-1", stage: "QUOTED" }, [
      draft("CHARTER", 100_000),
      draft("DISCOUNT", -20_000),
    ]);
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        data: expect.objectContaining({ discountBps: 2000, allowedBy: "admin" }),
      })
    );
  });

  it("refuses a broker before writing anything", async () => {
    const { ctx } = harness(BROKER);
    await expect(
      writePricedLines(
        ctx,
        { id: "trip-1", stage: "QUOTED" },
        [draft("CHARTER", 100_000), draft("DISCOUNT", -20_000)],
        {
          was: [row("CHARTER", 100_000)],
        }
      )
    ).rejects.toThrow(AccessDenied);
    expect(m.replacePricedLines).not.toHaveBeenCalled();
  });
});

describe("writeOwnerPay", () => {
  const boat = { id: "tb1", tripId: "trip-1", ownerPayCents: null, ownerAccountId: "owner-1" };
  const holdFacts = (
    o: { stage?: string; removedAt?: Date | null; lastRefundAt?: Date | null } = {}
  ) => ({
    stage: o.stage ?? "RESERVED",
    tripClosedAt: null,
    boatRemovedAt: o.removedAt ?? null,
    ownerPaySetAt: null,
    boatEndsAt: new Date("2026-11-01T20:00:00Z"),
    tripPaidCents: o.lastRefundAt ? 0 : 50_000,
    lastRefundAt: o.lastRefundAt ?? null,
    hasOpenDispute: false,
  });

  it("from rates: writes and settles after commit, stamping set_at only with an amount", async () => {
    const { ctx, effects } = harness(BROKER);
    m.loadPayoutHoldFacts.mockResolvedValue(new Map([["tb1", holdFacts()]]));
    expect(
      await writeOwnerPay(ctx, boat, 80_000, { byHand: false, boatName: "Sea Ray", why: "t" })
    ).toBe(true);
    expect(m.updateTripBoat).toHaveBeenCalledWith(ctx.tx, "tb1", {
      ownerPayCents: 80_000,
      ownerPaySetAt: NOW,
      ownerPaySetByUserId: null,
    });
    expect(effects).toHaveLength(1);
    await writeOwnerPay(ctx, { ...boat, ownerPayCents: 80_000 }, null, {
      byHand: false,
      boatName: "Sea Ray",
      why: "t",
    });
    expect(m.updateTripBoat).toHaveBeenLastCalledWith(ctx.tx, "tb1", {
      ownerPayCents: null,
      ownerPaySetAt: null,
      ownerPaySetByUserId: null,
    });
  });

  it("from rates: never lifts a decision hold (only a person does)", async () => {
    const { ctx, effects } = harness(BROKER);
    m.loadPayoutHoldFacts.mockResolvedValue(
      new Map([["tb1", holdFacts({ lastRefundAt: new Date("2026-10-20T15:00:00Z") })]])
    );
    expect(
      await writeOwnerPay(ctx, boat, 80_000, { byHand: false, boatName: "Sea Ray", why: "t" })
    ).toBe(false);
    expect(m.updateTripBoat).not.toHaveBeenCalled();
    expect(m.logEvent).not.toHaveBeenCalled();
    expect(effects).toHaveLength(0);
  });

  it("by hand: a decision even under a hold, with who set it", async () => {
    const { ctx } = harness(ADMIN);
    m.loadPayoutHoldFacts.mockResolvedValue(
      new Map([["tb1", holdFacts({ lastRefundAt: new Date("2026-10-20T15:00:00Z") })]])
    );
    expect(
      await writeOwnerPay(ctx, boat, null, { byHand: true, boatName: "Sea Ray", why: "t" })
    ).toBe(true);
    expect(m.loadPayoutHoldFacts).not.toHaveBeenCalled();
    expect(m.updateTripBoat).toHaveBeenCalledWith(ctx.tx, "tb1", {
      ownerPayCents: null,
      ownerPaySetAt: NOW,
      ownerPaySetByUserId: "admin-1",
    });
  });
});
