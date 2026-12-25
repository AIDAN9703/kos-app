import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * reserveIfPaid with the real confirmIfReady (trip-helpers), and reopenTrip
 * on top of them: the queries are faked over one trip row and its boats, which
 * the writes change, so the second lockTrip sees the first move.
 */
const m = vi.hoisted(() => ({
  lockTrip: vi.fn(),
  updateTrip: vi.fn(),
  getTripBoat: vi.fn(),
  getTripBoats: vi.fn(),
  lockTripBoats: vi.fn(),
  updateTripBoat: vi.fn(),
  getTripTimezone: vi.fn(),
  getTripEmailData: vi.fn(),
  loadOneTripMoneyFacts: vi.fn(),
  tripMoney: vi.fn(),
  holdTripDates: vi.fn(),
  releaseTripDates: vi.fn(),
  captainClashesOnTrip: vi.fn(),
  logEvent: vi.fn(),
  sendMessage: vi.fn(),
  alertTeam: vi.fn(),
  getTripOfferUse: vi.fn(),
}));

vi.mock("@/shared/lib/use-case", () => ({
  trySavepoint: async (ctx: Ctx, work: (sp: Ctx) => Promise<unknown>) => {
    try {
      return { ok: true, value: await work(ctx) };
    } catch (error) {
      return { ok: false, error };
    }
  },
}));
vi.mock("@/shared/money", async (actual) => ({
  ...(await actual<typeof import("@/shared/money")>()),
  tripMoney: m.tripMoney,
}));
vi.mock("../queries/trips.writes", () => ({ lockTrip: m.lockTrip, updateTrip: m.updateTrip }));
vi.mock("../queries/trips.reads", () => ({ getTripTimezone: m.getTripTimezone }));
vi.mock("../queries/trip-boats.reads", () => ({
  getTripBoat: m.getTripBoat,
  getTripBoats: m.getTripBoats,
  // No boats found: where they are now is region-move.test.ts's.
  getBoatRuleFacts: async () => new Map(),
}));
vi.mock("../queries/trip-boats.writes", () => ({
  lockTripBoats: m.lockTripBoats,
  updateTripBoat: m.updateTripBoat,
}));
vi.mock("../queries/trip-views.reads", () => ({ getTripEmailData: m.getTripEmailData }));
vi.mock("../queries/trip-money.reads", () => ({
  loadOneTripMoneyFacts: m.loadOneTripMoneyFacts,
}));
vi.mock("@/features/offers/queries/offers.reads", () => ({ getTripOfferUse: m.getTripOfferUse }));
vi.mock("./captain-checks", () => ({ captainClashesOnTrip: m.captainClashesOnTrip }));
// Owner confirmation's AUTO step has its own DB tests (test/db/owner-confirmation.test.ts).
vi.mock("./owner-answer-steps", () => ({ onTripReserved: vi.fn(async () => undefined) }));
vi.mock("@/features/availability/use-cases/hold-trip-dates", () => ({
  holdTripDates: m.holdTripDates,
}));
vi.mock("@/features/availability/use-cases/release-trip-dates", () => ({
  releaseTripDates: m.releaseTripDates,
}));
vi.mock("@/features/availability/use-cases/revert-checkout-hold", () => ({
  revertCheckoutHold: vi.fn(),
}));
vi.mock("@/features/availability/queries/imported-events.reads", () => ({
  importClashKey: (c: { uid: string }) => c.uid,
  listFlaggedImportClashes: vi.fn(),
}));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/messaging/send", () => ({ sendMessage: m.sendMessage }));
vi.mock("@/features/messaging/alerts", () => ({ alertTeam: m.alertTeam }));
vi.mock("@/features/payments/queries/payments.writes", () => ({ cancelOpenCheckouts: vi.fn() }));
vi.mock("@/features/payments/use-cases/expire-checkout-sessions.flow", () => ({
  expireCheckoutSessionsFlow: vi.fn(),
}));

const { reserveIfPaid } = await import("./reserve-if-paid");
const { reopenTrip } = await import("./reopen-trip");
const { confirmIfReady } = await import("./trip-helpers");
const { SlotTakenError } = await import("@/shared/lib/errors");

const NOW = new Date("2026-10-22T15:00:00Z");
const OK_AT = new Date("2026-10-20T15:00:00Z");

let trip: {
  id: string;
  number: number;
  stage: string;
  hiddenUntilPaid: boolean;
  payLaterSetAt: Date | null;
  customerId: string;
  offerId?: string | null;
};
let boats: {
  id: string;
  removedAt: Date | null;
  ownerConfirmedAt: Date | null;
  ownerConfirmedByUserId?: string | null;
  ownerConfirmationNote?: string | null;
  captainUserId: string | null;
}[];

function harness(actor: Ctx["actor"] = { kind: "STRIPE", eventId: null }) {
  const effects: (() => Promise<unknown>)[] = [];
  const ctx: Ctx = { tx: {} as Ctx["tx"], actor, now: NOW, after: (e) => void effects.push(e) };
  return { ctx, run: async () => Promise.all(effects.map((e) => e())) };
}

/** The trip's stage moves, in order, from the trip.stage_changed events. */
const moves = () =>
  m.logEvent.mock.calls
    .map(([, e]) => e as { type: string; after?: { stage?: string } })
    .filter((e) => e.type === "trip.stage_changed")
    .map((e) => e.after?.stage);

const confirmations = () =>
  m.sendMessage.mock.calls.filter(([msg]) => msg.template === "guest.trip_confirmed");

beforeEach(() => {
  vi.clearAllMocks();
  trip = {
    id: "trip1",
    number: 1042,
    stage: "QUOTED",
    hiddenUntilPaid: false,
    payLaterSetAt: null,
    customerId: "cust1",
  };
  // Staff had the owner's OK and a captain before the guest paid.
  boats = [{ id: "tb1", removedAt: null, ownerConfirmedAt: OK_AT, captainUserId: "cap1" }];
  m.lockTrip.mockImplementation(async () => ({ ...trip }));
  m.updateTrip.mockImplementation(async (_tx: unknown, _id: string, patch: object) => {
    Object.assign(trip, patch);
  });
  m.getTripBoats.mockImplementation(async () => boats.map((b) => ({ ...b })));
  m.lockTripBoats.mockImplementation(async () => boats.map((b) => ({ ...b })));
  m.updateTripBoat.mockImplementation(async (_tx: unknown, id: string, patch: object) => {
    Object.assign(boats.find((b) => b.id === id)!, patch);
  });
  m.getTripTimezone.mockResolvedValue("America/New_York");
  m.loadOneTripMoneyFacts.mockResolvedValue({});
  m.tripMoney.mockReturnValue({
    requiredToReserveCents: 50_000,
    paidCents: 50_000,
    receivedCents: 50_000,
  });
  m.captainClashesOnTrip.mockResolvedValue([]);
  m.holdTripDates.mockResolvedValue({ importClashes: [] });
  m.logEvent.mockResolvedValue("evt1");
  m.getTripEmailData.mockResolvedValue({
    tripId: "trip1",
    tripRef: "KOS-1042",
    customerName: "Ana",
    customerEmail: "ana@guests.test",
    customerPhone: null,
  });
  m.sendMessage.mockResolvedValue(undefined);
});

describe("reserveIfPaid and confirmIfReady", () => {
  it("confirms a paid trip whose owner's OK and captain came first, in one go", async () => {
    const h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("confirmed");
    expect(trip.stage).toBe("CONFIRMED");
    expect(moves()).toEqual(["RESERVED", "CONFIRMED"]);
    // Reserving is the sale: booked_at is stamped with the move.
    expect(m.updateTrip).toHaveBeenCalledWith(h.ctx.tx, "trip1", {
      hiddenUntilPaid: false,
      bookedAt: NOW,
      stage: "RESERVED",
    });
    expect(m.updateTrip).toHaveBeenLastCalledWith(h.ctx.tx, "trip1", {
      confirmedAt: NOW,
      confirmedByUserId: null, // Stripe: no user
      stage: "CONFIRMED",
    });

    // The guest hears once, after commit.
    expect(m.sendMessage).not.toHaveBeenCalled();
    await h.run();
    expect(confirmations()).toHaveLength(1);
    expect(confirmations()[0][0]).toMatchObject({
      channel: "EMAIL",
      dedupeKey: `trip_confirmed:trip1:${NOW.toISOString()}`,
      to: { address: "ana@guests.test" },
    });
  });

  it("credits the staff member who recorded a manual payment", async () => {
    const h = harness({ kind: "STAFF", userId: "staff1", roles: ["admin"] });
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "manual_payment" })).toBe(
      "confirmed"
    );
    expect(trip).toMatchObject({ stage: "CONFIRMED", confirmedByUserId: "staff1" });
  });

  it("confirms on pay later too", async () => {
    trip.payLaterSetAt = OK_AT;
    m.tripMoney.mockReturnValue({ requiredToReserveCents: 50_000, paidCents: 0, receivedCents: 0 });
    const h = harness({ kind: "STAFF", userId: "staff1", roles: ["admin"] });
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "pay_later" })).toBe("confirmed");
    expect(moves()).toEqual(["RESERVED", "CONFIRMED"]);
  });

  it.each([
    ["a second boat has no captain", { ownerConfirmedAt: OK_AT, captainUserId: null }],
    ["a second boat has no owner's OK", { ownerConfirmedAt: null, captainUserId: "cap2" }],
  ])("stays Reserved when %s", async (_, second) => {
    boats.push({ id: "tb2", removedAt: null, ...second });
    const h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("reserved");
    expect(trip.stage).toBe("RESERVED");
    expect(moves()).toEqual(["RESERVED"]);
    await h.run();
    expect(confirmations()).toHaveLength(0);
  });

  it("ignores a dropped boat's missing OK", async () => {
    boats = [
      { id: "tb1", removedAt: null, ownerConfirmedAt: OK_AT, captainUserId: "cap1" },
      { id: "tb2", removedAt: OK_AT, ownerConfirmedAt: null, captainUserId: null },
    ];
    const h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("confirmed");
    expect(trip.stage).toBe("CONFIRMED");
  });

  it("stays Reserved when a captain is on another trip at the time: staff swap the captain", async () => {
    trip.stage = "REQUESTED";
    m.captainClashesOnTrip.mockResolvedValue([
      {
        tripBoatId: "tb1",
        captainUserId: "cap1",
        captainName: "Dan",
        boatName: "Kismet",
        clashes: [{ number: 1050 }],
        violation: { code: "CAPTAIN_BUSY", message: "Dan is on KOS-1050.", hard: true },
      },
    ]);
    const h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("reserved");
    expect(trip.stage).toBe("RESERVED");
    expect(moves()).toEqual(["RESERVED"]);
    await h.run();
    expect(m.alertTeam).toHaveBeenCalledWith(expect.objectContaining({ kind: "captain_clash" }));
    expect(confirmations()).toHaveLength(0);
  });

  it("doesn't confirm a Reserved trip while its captain is on another trip, whatever came last", async () => {
    trip.stage = "RESERVED";
    const clash = {
      tripBoatId: "tb1",
      captainUserId: "cap1",
      captainName: "Sam",
      boatName: "Kismet",
      clashes: [{ number: 1050 }],
      violation: { code: "CAPTAIN_BUSY", message: "Sam is on KOS-1050.", hard: true },
    };
    m.captainClashesOnTrip.mockResolvedValueOnce([clash]);
    const h = harness();
    expect(await confirmIfReady(h.ctx, "trip1")).toBe(false);
    await h.run();
    expect(trip.stage).toBe("RESERVED");
    expect(confirmations()).toHaveLength(0);
    expect(m.alertTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "captain_clash",
        dedupeKey: "team:captain_clash:ready:tb1:cap1",
        note: expect.stringContaining("confirmed within 15 minutes"),
        lines: expect.arrayContaining([{ label: "Also on", value: "KOS-1050" }]),
      })
    );
    // Sorted out on the other trip: the same step confirms it.
    expect(await confirmIfReady(h.ctx, "trip1")).toBe(true);
    expect(trip.stage).toBe("CONFIRMED");
  });

  it("doesn't confirm when it doesn't reserve", async () => {
    // Not enough paid.
    m.tripMoney.mockReturnValue({
      requiredToReserveCents: 50_000,
      paidCents: 20_000,
      receivedCents: 20_000,
    });
    let h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("not_enough");

    // The dates were taken.
    m.tripMoney.mockReturnValue({
      requiredToReserveCents: 50_000,
      paidCents: 50_000,
      receivedCents: 50_000,
    });
    m.holdTripDates.mockRejectedValueOnce(new SlotTakenError([]));
    h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("slot_taken");

    // Already booked, or closed.
    trip.stage = "RESERVED";
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("unchanged");
    trip.stage = "CANCELLED";
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("not_open");

    expect(moves()).toEqual([]);
    await h.run();
    expect(confirmations()).toHaveLength(0);
  });

  it("confirms once: a second payment on the Confirmed trip changes nothing", async () => {
    const h = harness();
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("confirmed");
    expect(await reserveIfPaid(h.ctx, { tripId: "trip1", via: "payment" })).toBe("unchanged");
    expect(moves()).toEqual(["RESERVED", "CONFIRMED"]);
    await h.run();
    expect(confirmations()).toHaveLength(1);
  });
});

describe("reopenTrip", () => {
  it("reserves a Lost trip paid meanwhile, but asks for the owner's OK again (rule 6.4)", async () => {
    // Lost with the OK and a captain on file; the deposit landed while it was Lost.
    trip.stage = "LOST";
    boats[0] = {
      ...boats[0],
      ownerConfirmedByUserId: "staff1",
      ownerConfirmationNote: "Owner said yes by phone",
    };
    m.loadOneTripMoneyFacts.mockResolvedValue({
      stage: "REQUESTED",
      schedule: { payLater: false },
    });
    const h = harness({ kind: "STAFF", userId: "staff1", roles: ["admin"] });
    await reopenTrip(h.ctx, { tripId: "trip1" });

    expect(moves()).toEqual(["REQUESTED", "RESERVED"]);
    expect(trip.stage).toBe("RESERVED");
    expect(boats[0]).toMatchObject({
      ownerConfirmedAt: null,
      ownerConfirmedByUserId: null,
      ownerConfirmationNote: null,
      captainUserId: "cap1",
    });
    await h.run();
    expect(confirmations()).toHaveLength(0);
  });

  describe("a trip with a code", () => {
    const reopen = async () => {
      trip.stage = "LOST";
      m.loadOneTripMoneyFacts.mockResolvedValue({
        stage: "REQUESTED",
        schedule: { payLater: false },
      });
      m.tripMoney.mockReturnValue({ paidCents: 0, requiredToReserveCents: 50_000 });
      const h = harness({ kind: "STAFF", userId: "staff1", roles: ["admin"] });
      return reopenTrip(h.ctx, { tripId: "trip1" });
    };

    it("keeps it, and says when that takes the code past its limit", async () => {
      trip.offerId = "offer-1";
      m.getTripOfferUse.mockResolvedValue({ code: "HOLIDAY", used: 11, booked: 4, maxUses: 10 });
      expect(await reopen()).toEqual({
        note: "HOLIDAY is past its limit: used on 11 trips, and the limit is 10.",
      });
      expect(trip).toMatchObject({ stage: "REQUESTED", offerId: "offer-1" });
    });

    it("says nothing inside the limit, or without a code", async () => {
      trip.offerId = "offer-1";
      m.getTripOfferUse.mockResolvedValue({ code: "HOLIDAY", used: 10, booked: 4, maxUses: 10 });
      expect(await reopen()).toEqual({ note: null });
      trip.offerId = null;
      m.getTripOfferUse.mockClear();
      expect(await reopen()).toEqual({ note: null });
      expect(m.getTripOfferUse).not.toHaveBeenCalled();
    });
  });
});
