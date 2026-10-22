import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import type { DraftLine } from "../domain/pricing";
import type { TripLineRow } from "../trip.types";

const m = vi.hoisted(() => ({
  getPolicy: vi.fn(),
  logEvent: vi.fn(),
  settleTripBoatPayoutFlow: vi.fn(),
  updateTripBoat: vi.fn(),
  getLines: vi.fn(),
  replacePricedLines: vi.fn(),
  loadPayoutHoldFacts: vi.fn(),
  cancelCheckouts: vi.fn(),
}));

vi.mock("@/features/app-settings/queries/policy.reads", () => ({ getPolicy: m.getPolicy }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/owner-payouts/use-cases/settle-trip-boat-payout.flow", () => ({
  settleTripBoatPayoutFlow: m.settleTripBoatPayoutFlow,
}));
vi.mock("../queries/trip-boats.reads", () => ({
  getBoatRuleFacts: vi.fn(),
  getTripBoats: vi.fn(),
}));
vi.mock("../queries/trip-boats.writes", () => ({ updateTripBoat: m.updateTripBoat }));
vi.mock("../queries/trip-lines.reads", () => ({ getAddOnPrices: vi.fn(), getLines: m.getLines }));
vi.mock("../queries/trip-lines.writes", () => ({ replacePricedLines: m.replacePricedLines }));
vi.mock("../queries/trip-money.reads", () => ({ loadPayoutHoldFacts: m.loadPayoutHoldFacts }));
vi.mock("./trip-helpers", () => ({
  actorUserId: (ctx: Ctx) => (ctx.actor.kind === "STAFF" ? ctx.actor.userId : null),
  cancelCheckouts: m.cancelCheckouts,
}));

const { checkDiscountLimit, writeOwnerPay, writePricedLines } = await import("./trip-pricing");
const { AccessDenied } = await import("@/shared/lib/errors");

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
  m.getPolicy.mockResolvedValue({ brokerMaxDiscountBps: 1000 });
  m.logEvent.mockResolvedValue("event-1");
  m.getLines.mockResolvedValue([]);
  m.replacePricedLines.mockResolvedValue({ before: [], after: [] });
  m.loadPayoutHoldFacts.mockResolvedValue(new Map());
});

describe("checkDiscountLimit", () => {
  // An admin allowed 15% off a 200k charter: 30k.
  const allowed = [row("CHARTER", 200_000), row("DISCOUNT", -30_000)];

  it("is nothing to check within the limit", async () => {
    const { ctx } = harness(BROKER);
    expect(
      await checkDiscountLimit(ctx, [], [draft("CHARTER", 100_000), draft("DISCOUNT", -10_000)])
    ).toBeNull();
  });

  it("needs an admin to go over the limit", async () => {
    const next = [draft("CHARTER", 100_000), draft("DISCOUNT", -10_001)];
    await expect(checkDiscountLimit(harness(BROKER).ctx, [], next)).rejects.toThrow(AccessDenied);
    expect(await checkDiscountLimit(harness(ADMIN).ctx, [], next)).toEqual({
      discountOverLimit: true,
      discountBps: 1000,
      maxDiscountBps: 1000,
      allowedBy: "admin",
    });
  });

  it("lets a broker reprice around an allowed discount while its share doesn't grow", async () => {
    const next = [draft("CHARTER", 200_000), draft("ADD_ON", 20_000), draft("DISCOUNT", -30_000)];
    expect(await checkDiscountLimit(harness(BROKER).ctx, allowed, next)).toMatchObject({
      allowedBy: "kept",
      discountBps: 1364,
    });
  });

  it("refuses a broker the same amount off a smaller base (a cheaper boat, a dropped boat)", async () => {
    const cheaper = [draft("CHARTER", 100_000), draft("DISCOUNT", -30_000)];
    await expect(checkDiscountLimit(harness(BROKER).ctx, allowed, cheaper)).rejects.toThrow(
      /needs an admin/
    );
    expect(await checkDiscountLimit(harness(ADMIN).ctx, allowed, cheaper)).toMatchObject({
      allowedBy: "admin",
      discountBps: 3000,
    });
  });

  it("ignores refund credits in the share it started from", async () => {
    const was = [...allowed, row("REFUND_CREDIT", -50_000)];
    const next = [draft("CHARTER", 200_000), draft("DISCOUNT", -30_000)];
    expect(await checkDiscountLimit(harness(BROKER).ctx, was, next)).toMatchObject({
      allowedBy: "kept",
    });
  });
});

describe("writePricedLines", () => {
  it("checks the limit against the lines it started from, and logs an allowed discount", async () => {
    const { ctx } = harness(ADMIN);
    m.getLines.mockResolvedValue([row("CHARTER", 100_000)]);
    await writePricedLines(ctx, { id: "trip-1", stage: "QUOTED" }, [
      draft("CHARTER", 100_000),
      draft("DISCOUNT", -20_000),
    ]);
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        data: expect.objectContaining({
          discountOverLimit: true,
          discountBps: 2000,
          allowedBy: "admin",
        }),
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
