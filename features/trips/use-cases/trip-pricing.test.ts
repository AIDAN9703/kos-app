import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OfferTerms } from "@/features/offers/offer.types";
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
  getTripOfferId: vi.fn(),
  getTripOfferTerms: vi.fn(),
  claimOffer: vi.fn(),
  removeOffer: vi.fn(),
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
  getTripOfferId: m.getTripOfferId,
}));
vi.mock("../queries/trip-lines.writes", () => ({ replacePricedLines: m.replacePricedLines }));
vi.mock("../queries/trip-money.reads", () => ({ loadPayoutHoldFacts: m.loadPayoutHoldFacts }));
vi.mock("@/features/offers/queries/offers.reads", () => ({
  getTripOfferTerms: m.getTripOfferTerms,
}));
vi.mock("@/features/offers/use-cases/claim-offer", () => ({ claimOffer: m.claimOffer }));
vi.mock("@/features/offers/use-cases/remove-offer", () => ({ removeOffer: m.removeOffer }));
vi.mock("./trip-helpers", () => ({
  actorUserId: (ctx: Ctx) => (ctx.actor.kind === "STAFF" ? ctx.actor.userId : null),
  cancelCheckouts: m.cancelCheckouts,
}));

const {
  changeTripOffer,
  checkDiscount,
  resolveAddOns,
  tripOffer,
  writeOwnerPay,
  writePricedLines,
} = await import("./trip-pricing");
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
    offerId: null,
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
  m.getTripOfferId.mockResolvedValue(null);
});

const HOLIDAY: OfferTerms = {
  offerId: "offer-1",
  code: "HOLIDAY",
  percentBps: 1_000,
  amountCents: null,
  minCharterCents: null,
};
const codeDraft = (unitCents: number, offerId = "offer-1"): DraftLine => ({
  ...draft("DISCOUNT", unitCents),
  offerId,
});
const codeRow = (amountCents: number): TripLineRow => ({
  ...row("DISCOUNT", amountCents),
  offerId: "offer-1",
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
      "Only an admin can give a discount."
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

  it("is nothing to check for a code: it isn't a hand discount", () => {
    const next = [draft("CHARTER", 100_000), codeDraft(-10_000)];
    expect(checkDiscount(harness(BROKER).ctx, [], next)).toBeNull();
    expect(checkDiscount(harness(BROKER).ctx, [codeRow(-5_000)], next)).toBeNull();
  });

  it("doesn't take a code put on or off for a hand discount that grew", () => {
    const withCode = [draft("CHARTER", 200_000), codeDraft(-20_000), draft("DISCOUNT", -30_000)];
    expect(checkDiscount(harness(BROKER).ctx, given, withCode)).toEqual({
      allowedBy: "kept",
      discountBps: 1_500,
    });
    const wasWithCode = [...given, codeRow(-20_000)];
    const without = [draft("CHARTER", 200_000), draft("DISCOUNT", -30_000)];
    expect(checkDiscount(harness(BROKER).ctx, wasWithCode, without)).toEqual({
      allowedBy: "kept",
      discountBps: 1_500,
    });
  });

  it("never lets a code hide a hand discount: the first one still needs an admin", () => {
    const was = [row("CHARTER", 200_000), codeRow(-20_000)];
    const next = [draft("CHARTER", 200_000), codeDraft(-20_000), draft("DISCOUNT", -100)];
    expect(() => checkDiscount(harness(BROKER).ctx, was, next)).toThrow(AccessDenied);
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

describe("writePricedLines and the trip's code", () => {
  const TRIP = { id: "trip-1", stage: "QUOTED" } as const;

  it("refuses to write lines that lost the code, or carry one the trip hasn't", async () => {
    const { ctx } = harness(ADMIN);
    m.getTripOfferId.mockResolvedValue("offer-1");
    await expect(writePricedLines(ctx, TRIP, [draft("CHARTER", 100_000)])).rejects.toThrow(
      /no line for it/
    );
    m.getTripOfferId.mockResolvedValue(null);
    await expect(
      writePricedLines(ctx, TRIP, [draft("CHARTER", 100_000), codeDraft(-10_000)])
    ).rejects.toThrow(/isn't the trip's code/);
    expect(m.replacePricedLines).not.toHaveBeenCalled();
    expect(m.logEvent).not.toHaveBeenCalled();
  });

  it("writes them when they agree, and says what happened to the code", async () => {
    const { ctx } = harness(BROKER);
    m.getTripOfferId.mockResolvedValue("offer-1");
    m.replacePricedLines.mockResolvedValue({
      before: [row("CHARTER", 100_000)],
      after: [row("CHARTER", 100_000), codeRow(-10_000)],
    });
    await writePricedLines(ctx, TRIP, [draft("CHARTER", 100_000), codeDraft(-10_000)], {
      offer: { added: "HOLIDAY", removed: null },
    });
    expect(m.logEvent).toHaveBeenCalledWith(
      ctx,
      expect.objectContaining({
        summary: "Price: $1,000.00 → $900.00 · HOLIDAY added",
        data: { offer: { added: "HOLIDAY", removed: null } },
      })
    );
    expect(m.cancelCheckouts).toHaveBeenCalledTimes(1);
  });

  it("logs a trip without a code as it always did: no data of its own", async () => {
    const { ctx } = harness(BROKER);
    m.replacePricedLines.mockResolvedValue({
      before: [row("CHARTER", 100_000)],
      after: [row("CHARTER", 100_000)],
    });
    await writePricedLines(ctx, TRIP, [draft("CHARTER", 100_000)]);
    const [, event] = m.logEvent.mock.calls[0];
    expect(event.summary).toBe("Price updated: $1,000.00");
    expect(event.data).toBeUndefined();
  });
});

describe("the code a reprice leaves on the trip", () => {
  const none = { id: "trip-1", offerId: null };
  const has = { id: "trip-1", offerId: "offer-1" };
  const charter = () => 100_000;

  beforeEach(() => {
    m.getTripOfferTerms.mockResolvedValue(HOLIDAY);
    m.claimOffer.mockResolvedValue({ ...HOLIDAY, offerId: "offer-2", code: "SAIL200" });
  });

  it("asks nothing about offers for a trip without a code", async () => {
    const { ctx } = harness(ADMIN);
    expect(await tripOffer(ctx, none)).toBeNull();
    for (const typed of [undefined, null]) {
      expect(await changeTripOffer(ctx, none, typed, charter)).toEqual({
        offer: null,
        change: null,
      });
    }
    expect(m.getTripOfferTerms).not.toHaveBeenCalled();
    expect(m.claimOffer).not.toHaveBeenCalled();
    expect(m.removeOffer).not.toHaveBeenCalled();
  });

  it("keeps the code when it's left out, or typed again: an ended offer still reprices", async () => {
    const { ctx } = harness(ADMIN);
    for (const typed of [undefined, "HOLIDAY", " holi day "]) {
      expect(await changeTripOffer(ctx, has, typed, charter)).toEqual({
        offer: HOLIDAY,
        change: null,
      });
    }
    expect(m.claimOffer).not.toHaveBeenCalled();
  });

  it("claims a new one against the new charter, in place of the old", async () => {
    const { ctx } = harness(ADMIN);
    expect(await changeTripOffer(ctx, has, "sail200", charter)).toMatchObject({
      offer: { offerId: "offer-2" },
      change: { added: "SAIL200", removed: "HOLIDAY" },
    });
    expect(m.claimOffer).toHaveBeenCalledWith(ctx, {
      tripId: "trip-1",
      code: "sail200",
      charterCents: 100_000,
    });
  });

  it("takes it off with null", async () => {
    const { ctx } = harness(ADMIN);
    expect(await changeTripOffer(ctx, has, null, charter)).toEqual({
      offer: null,
      change: { added: null, removed: "HOLIDAY" },
    });
    expect(m.removeOffer).toHaveBeenCalledWith(ctx, { tripId: "trip-1" });
  });

  it("lets a broker reprice around the code, and never change it", async () => {
    const { ctx } = harness(BROKER);
    for (const typed of [undefined, "holiday"]) {
      expect(await changeTripOffer(ctx, has, typed, charter)).toEqual({
        offer: HOLIDAY,
        change: null,
      });
    }
    expect(await changeTripOffer(ctx, none, null, charter)).toEqual({ offer: null, change: null });
    for (const typed of [null, "SAIL200"]) {
      const refused = changeTripOffer(ctx, has, typed, charter);
      await expect(refused).rejects.toBeInstanceOf(AccessDenied);
      await expect(refused).rejects.toThrow("Only the KOS team can change a trip's code.");
    }
    expect(m.removeOffer).not.toHaveBeenCalled();
    expect(m.claimOffer).not.toHaveBeenCalled();
  });

  it("stops rather than quietly drop a code whose terms can't be read", async () => {
    m.getTripOfferTerms.mockResolvedValue(null);
    await expect(tripOffer(harness(ADMIN).ctx, has)).rejects.toThrow(/its terms are gone/);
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
