import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import { cronActor } from "@/shared/lib/auth/actor";
import { RuleError, SlotTakenError } from "@/shared/lib/errors";
import type { TripBoatSlot } from "../queries/busy-time.reads";
import type { ImportClash } from "../queries/imported-events.reads";

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: vi.fn(async () => "event-1") }));
// No owner was asked about these holds (owner confirmation's wording has DB tests).
vi.mock("@/features/trips/queries/owner-asks.reads", () => ({ getOwnerAskFacts: vi.fn(async () => []) }));
vi.mock("./log-expired-holds.flow", () => ({ logExpiredHoldsFlow: vi.fn(async () => undefined) }));
vi.mock("../queries/busy-time.reads", () => ({
  listTripBoatSlots: vi.fn(),
  findBusyConflicts: vi.fn(),
}));
vi.mock("../queries/busy-time.writes", () => ({
  deleteExpiredHolds: vi.fn(),
  upsertTripBusy: vi.fn(),
}));
vi.mock("../queries/imported-events.reads", async (importOriginal) => ({
  importClashKey: (await importOriginal<typeof import("../queries/imported-events.reads")>())
    .importClashKey,
  findImportClashes: vi.fn(),
  listFlaggedImportClashes: vi.fn(),
}));

const { lockTrip } = await import("@/features/trips/queries/trips.writes");
const { logEvent } = await import("@/features/history/log");
const { logExpiredHoldsFlow } = await import("./log-expired-holds.flow");
const reads = await import("../queries/busy-time.reads");
const writes = await import("../queries/busy-time.writes");
const imports = await import("../queries/imported-events.reads");
const { holdTripDates, nextTripBusy } = await import("./hold-trip-dates");

const NOW = new Date("2026-07-01T12:00:00Z");
const LATER = new Date("2026-07-03T12:00:00Z");
const MUCH_LATER = new Date("2026-07-05T12:00:00Z");
const TRIP = { id: "trip-1", number: 1042 };

function slot(over: Partial<TripBoatSlot>): TripBoatSlot {
  return {
    tripBoatId: "tb-a",
    tripId: TRIP.id,
    boatId: "boat-a",
    boatName: "Sea Ray",
    timezone: "America/New_York",
    startsAt: new Date("2026-07-10T14:00:00Z"),
    endsAt: new Date("2026-07-10T18:00:00Z"),
    turnaroundMinutes: 30,
    busy: null,
    ...over,
  };
}

function makeCtx() {
  const effects: (() => Promise<unknown>)[] = [];
  const tx = {
    transaction: async (fn: (sp: unknown) => unknown) => fn(tx),
  } as unknown as Ctx["tx"];
  const ctx: Ctx = { tx, actor: cronActor("test"), now: NOW, after: (e) => void effects.push(e) };
  return { ctx, effects };
}

const calls: string[] = [];

beforeEach(() => {
  vi.clearAllMocks();
  calls.length = 0;
  vi.mocked(lockTrip).mockImplementation(async (_tx, id) => {
    calls.push(`lock ${id}`);
    return TRIP as never;
  });
  vi.mocked(writes.deleteExpiredHolds).mockImplementation(async (_tx, _now, boatIds) => {
    calls.push(`clear ${boatIds?.join(",")}`);
    return [];
  });
  vi.mocked(writes.upsertTripBusy).mockImplementation(async (_tx, r) => {
    calls.push(`upsert ${r.boatId}`);
  });
  vi.mocked(imports.findImportClashes).mockResolvedValue([]);
  vi.mocked(imports.listFlaggedImportClashes).mockImplementation(async () => new Set());
  vi.mocked(reads.findBusyConflicts).mockResolvedValue([]);
});

describe("nextTripBusy", () => {
  const hold = (kind: "QUOTE_HOLD" | "CHECKOUT_HOLD", expiresAt: Date) => ({ kind, expiresAt });

  it("writes what's asked when there's no row", () => {
    expect(nextTripBusy(hold("QUOTE_HOLD", LATER), null)).toEqual(hold("QUOTE_HOLD", LATER));
    expect(nextTripBusy({ kind: "TRIP", expiresAt: LATER }, null)).toEqual({
      kind: "TRIP",
      expiresAt: null,
    });
  });

  it("moves up, dropping the expiry once it's no hold", () => {
    expect(nextTripBusy({ kind: "TRIP", expiresAt: null }, hold("CHECKOUT_HOLD", LATER))).toEqual({
      kind: "TRIP",
      expiresAt: null,
    });
    expect(
      nextTripBusy({ kind: "PAYMENT_CLEARING", expiresAt: null }, hold("QUOTE_HOLD", LATER))
    ).toEqual({ kind: "PAYMENT_CLEARING", expiresAt: null });
  });

  it("never moves down", () => {
    expect(nextTripBusy(hold("CHECKOUT_HOLD", LATER), { kind: "TRIP", expiresAt: null })).toEqual({
      kind: "TRIP",
      expiresAt: null,
    });
    expect(
      nextTripBusy(hold("QUOTE_HOLD", LATER), { kind: "PAYMENT_CLEARING", expiresAt: null })
    ).toEqual({ kind: "PAYMENT_CLEARING", expiresAt: null });
    expect(
      nextTripBusy({ kind: "PAYMENT_CLEARING", expiresAt: null }, { kind: "TRIP", expiresAt: null })
    ).toEqual({
      kind: "TRIP",
      expiresAt: null,
    });
    expect(nextTripBusy(hold("QUOTE_HOLD", MUCH_LATER), hold("CHECKOUT_HOLD", LATER))).toEqual(
      hold("CHECKOUT_HOLD", MUCH_LATER)
    );
  });

  it("keeps the later expiry of two holds", () => {
    expect(nextTripBusy(hold("CHECKOUT_HOLD", LATER), hold("QUOTE_HOLD", MUCH_LATER))).toEqual(
      hold("CHECKOUT_HOLD", MUCH_LATER)
    );
    expect(nextTripBusy(hold("QUOTE_HOLD", MUCH_LATER), hold("QUOTE_HOLD", LATER))).toEqual(
      hold("QUOTE_HOLD", MUCH_LATER)
    );
    expect(nextTripBusy(hold("QUOTE_HOLD", LATER), hold("QUOTE_HOLD", MUCH_LATER))).toEqual(
      hold("QUOTE_HOLD", MUCH_LATER)
    );
  });
});

describe("holdTripDates", () => {
  it("locks the trip, then clears and writes each boat in boat_id order, padded", async () => {
    vi.mocked(reads.listTripBoatSlots).mockResolvedValue([
      slot({ tripBoatId: "tb-a", boatId: "boat-a" }),
      slot({ tripBoatId: "tb-b", boatId: "boat-b", turnaroundMinutes: 60 }),
    ]);
    const { ctx } = makeCtx();
    const out = await holdTripDates(ctx, {
      tripId: TRIP.id,
      kind: "QUOTE_HOLD",
      expiresAt: LATER,
      imports: "skip",
    });
    expect(out).toEqual({ importClashes: [] });
    expect(calls).toEqual([
      "lock trip-1",
      "clear boat-a",
      "upsert boat-a",
      "clear boat-b",
      "upsert boat-b",
    ]);
    expect(vi.mocked(writes.upsertTripBusy).mock.calls.map((c) => c[1])).toEqual([
      {
        tripBoatId: "tb-a",
        boatId: "boat-a",
        kind: "QUOTE_HOLD",
        startsAt: new Date("2026-07-10T14:00:00Z"),
        endsAt: new Date("2026-07-10T18:00:00Z"),
        busyUntil: new Date("2026-07-10T18:30:00Z"),
        expiresAt: LATER,
      },
      {
        tripBoatId: "tb-b",
        boatId: "boat-b",
        kind: "QUOTE_HOLD",
        startsAt: new Date("2026-07-10T14:00:00Z"),
        endsAt: new Date("2026-07-10T18:00:00Z"),
        busyUntil: new Date("2026-07-10T19:00:00Z"),
        expiresAt: LATER,
      },
    ]);
    expect(imports.findImportClashes).not.toHaveBeenCalled();
  });

  it("keeps a trip a trip when a checkout hold is asked for", async () => {
    vi.mocked(reads.listTripBoatSlots).mockResolvedValue([
      slot({ busy: { id: "bt-1", kind: "TRIP", expiresAt: null } }),
    ]);
    const { ctx } = makeCtx();
    await holdTripDates(ctx, {
      tripId: TRIP.id,
      kind: "CHECKOUT_HOLD",
      expiresAt: LATER,
      imports: "skip",
    });
    expect(vi.mocked(writes.upsertTripBusy).mock.calls[0][1]).toMatchObject({
      kind: "TRIP",
      expiresAt: null,
    });
  });

  it("re-inserts its own hold at the asked expiry once it had run out, and logs that", async () => {
    vi.mocked(reads.listTripBoatSlots).mockResolvedValue([
      slot({
        busy: { id: "bt-1", kind: "QUOTE_HOLD", expiresAt: new Date("2026-07-01T11:00:00Z") },
      }),
    ]);
    vi.mocked(writes.deleteExpiredHolds).mockResolvedValue([
      {
        tripBoatId: "tb-a",
        tripId: TRIP.id,
        boatId: "boat-a",
        kind: "QUOTE_HOLD",
        expiresAt: new Date("2026-07-01T11:00:00Z"),
      },
      {
        tripBoatId: "tb-other",
        tripId: "trip-other",
        boatId: "boat-a",
        kind: "CHECKOUT_HOLD",
        expiresAt: new Date("2026-07-01T11:30:00Z"),
      },
    ]);
    const { ctx, effects } = makeCtx();
    await holdTripDates(ctx, {
      tripId: TRIP.id,
      kind: "CHECKOUT_HOLD",
      expiresAt: LATER,
      imports: "skip",
    });
    expect(vi.mocked(writes.upsertTripBusy).mock.calls[0][1]).toMatchObject({
      kind: "CHECKOUT_HOLD",
      expiresAt: LATER,
    });
    // Its own: logged in this transaction. The other trip's: after commit, in its own.
    expect(vi.mocked(logEvent).mock.calls.map((c) => c[1].tripId)).toEqual([TRIP.id]);
    expect(vi.mocked(logEvent).mock.calls[0][1].type).toBe("trip.hold_expired");
    expect(logExpiredHoldsFlow).not.toHaveBeenCalled();
    expect(effects).toHaveLength(1);
    await effects[0]();
    expect(vi.mocked(logExpiredHoldsFlow).mock.calls[0][0].map((h) => h.tripId)).toEqual([
      "trip-other",
    ]);
    expect(vi.mocked(logExpiredHoldsFlow).mock.calls[0][1]).toEqual(NOW);
  });

  it("reads the clashing rows back when the slot is taken", async () => {
    vi.mocked(reads.listTripBoatSlots).mockResolvedValue([
      slot({ tripBoatId: "tb-a", boatId: "boat-a" }),
      slot({ tripBoatId: "tb-b", boatId: "boat-b" }),
    ]);
    vi.mocked(writes.upsertTripBusy).mockRejectedValueOnce(new SlotTakenError([]));
    const conflict = {
      boatId: "boat-a",
      startsAt: new Date("2026-07-10T12:00:00Z"),
      busyUntil: new Date("2026-07-10T15:00:00Z"),
      kind: "TRIP",
      tripRef: "KOS-1001",
    };
    vi.mocked(reads.findBusyConflicts).mockResolvedValue([conflict]);
    const { ctx } = makeCtx();
    const error = await holdTripDates(ctx, {
      tripId: TRIP.id,
      kind: "TRIP",
      expiresAt: null,
      imports: "skip",
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SlotTakenError);
    expect((error as SlotTakenError).conflicts).toEqual([conflict]);
    expect(vi.mocked(reads.findBusyConflicts).mock.calls[0].slice(1)).toEqual([
      [
        {
          boatId: "boat-a",
          startsAt: new Date("2026-07-10T14:00:00Z"),
          busyUntil: new Date("2026-07-10T18:30:00Z"),
        },
      ],
      ["tb-a", "tb-b"],
      NOW,
    ]);
    // The second boat is never written.
    expect(writes.upsertTripBusy).toHaveBeenCalledTimes(1);
  });

  it("passes any other failure through as it was", async () => {
    vi.mocked(reads.listTripBoatSlots).mockResolvedValue([slot({})]);
    vi.mocked(writes.upsertTripBusy).mockRejectedValueOnce(new Error("connection lost"));
    const { ctx } = makeCtx();
    await expect(
      holdTripDates(ctx, { tripId: TRIP.id, kind: "TRIP", expiresAt: null, imports: "skip" })
    ).rejects.toThrow("connection lost");
    expect(reads.findBusyConflicts).not.toHaveBeenCalled();
  });

  it("does nothing for a trip with no active boats", async () => {
    vi.mocked(reads.listTripBoatSlots).mockResolvedValue([]);
    const { ctx } = makeCtx();
    expect(
      await holdTripDates(ctx, { tripId: TRIP.id, kind: "TRIP", expiresAt: null, imports: "flag" })
    ).toEqual({ importClashes: [] });
    expect(writes.upsertTripBusy).not.toHaveBeenCalled();
  });

  it("refuses a hold with no expiry, or one already past", async () => {
    const { ctx } = makeCtx();
    await expect(
      holdTripDates(ctx, { tripId: TRIP.id, kind: "QUOTE_HOLD", expiresAt: null, imports: "skip" })
    ).rejects.toThrow(/needs an expiry/);
    await expect(
      holdTripDates(ctx, {
        tripId: TRIP.id,
        kind: "CHECKOUT_HOLD",
        expiresAt: NOW,
        imports: "skip",
      })
    ).rejects.toThrow(/needs an expiry/);
    expect(lockTrip).not.toHaveBeenCalled();
  });

  describe("imported calendars", () => {
    const clash: ImportClash = {
      boatId: "boat-a",
      uid: "owner-1",
      summary: "Boatsetter: Smith",
      startsAt: new Date("2026-07-10T16:00:00Z"),
      endsAt: new Date("2026-07-10T20:00:00Z"),
    };
    beforeEach(() => {
      vi.mocked(reads.listTripBoatSlots).mockResolvedValue([
        slot({}),
        slot({ tripBoatId: "tb-b", boatId: "boat-b", boatName: "Azimut" }),
      ]);
      vi.mocked(imports.findImportClashes).mockImplementation(async (_q, windows) =>
        windows[0].boatId === "boat-a" ? [clash] : []
      );
    });

    it("checks each boat's padded window", async () => {
      const { ctx } = makeCtx();
      await holdTripDates(ctx, { tripId: TRIP.id, kind: "TRIP", expiresAt: null, imports: "flag" });
      expect(vi.mocked(imports.findImportClashes).mock.calls.map((c) => c[1])).toEqual([
        [
          {
            boatId: "boat-a",
            startsAt: new Date("2026-07-10T14:00:00Z"),
            busyUntil: new Date("2026-07-10T18:30:00Z"),
          },
        ],
        [
          {
            boatId: "boat-b",
            startsAt: new Date("2026-07-10T14:00:00Z"),
            busyUntil: new Date("2026-07-10T18:30:00Z"),
          },
        ],
      ]);
    });

    it("refuses a guest, without saying what the owner's calendar says", async () => {
      const { ctx } = makeCtx();
      const error = await holdTripDates(ctx, {
        tripId: TRIP.id,
        kind: "CHECKOUT_HOLD",
        expiresAt: LATER,
        imports: "refuse",
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RuleError);
      expect((error as RuleError).violations).toEqual([
        { code: "IMPORTED_CLASH", message: "This boat isn't available at that time.", hard: true },
      ]);
      expect((error as RuleError).message).not.toContain("Smith");
      expect(writes.upsertTripBusy).not.toHaveBeenCalled();
    });

    it("warns staff until they acknowledge, then holds the dates", async () => {
      const { ctx } = makeCtx();
      const error = await holdTripDates(ctx, {
        tripId: TRIP.id,
        kind: "QUOTE_HOLD",
        expiresAt: LATER,
        imports: "warn",
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RuleError);
      expect((error as RuleError).violations).toEqual([
        expect.objectContaining({ code: "IMPORTED_CLASH", hard: false }),
      ]);
      expect((error as RuleError).message).toContain("Sea Ray");
      expect(writes.upsertTripBusy).not.toHaveBeenCalled();

      const { ctx: ackCtx, effects } = makeCtx();
      const out = await holdTripDates(ackCtx, {
        tripId: TRIP.id,
        kind: "QUOTE_HOLD",
        expiresAt: LATER,
        imports: "warn",
        acknowledgeWarnings: true,
      });
      expect(out.importClashes).toHaveLength(1);
      expect(writes.upsertTripBusy).toHaveBeenCalledTimes(2);
      // What staff accepted is recorded as flagged, so the hourly sync doesn't alert on it.
      expect(imports.listFlaggedImportClashes).toHaveBeenCalledWith(ackCtx.tx, ["tb-a"]);
      expect(vi.mocked(logEvent).mock.calls.map((c) => c[1])).toEqual([
        expect.objectContaining({
          tripId: TRIP.id,
          tripBoatId: "tb-a",
          boatId: "boat-a",
          type: "trip.import_clash",
          data: {
            uid: "owner-1",
            summary: "Boatsetter: Smith",
            startsAt: "2026-07-10T16:00:00.000Z",
            endsAt: "2026-07-10T20:00:00.000Z",
            acknowledged: true,
          },
        }),
      ]);
      expect(effects).toHaveLength(0);
    });

    it("records an accepted clash once: not again when it's flagged, nor twice from two calendars", async () => {
      vi.mocked(imports.findImportClashes).mockImplementation(async (_q, windows) =>
        windows[0].boatId === "boat-a"
          ? [clash, { ...clash }, { ...clash, uid: "owner-2" }]
          : [{ ...clash, boatId: "boat-b" }]
      );
      vi.mocked(imports.listFlaggedImportClashes).mockResolvedValue(
        new Set(["tb-b|owner-1:2026-07-10T16:00:00.000Z"])
      );
      const { ctx } = makeCtx();
      const out = await holdTripDates(ctx, {
        tripId: TRIP.id,
        kind: "QUOTE_HOLD",
        expiresAt: LATER,
        imports: "warn",
        acknowledgeWarnings: true,
      });
      expect(out.importClashes).toHaveLength(4);
      expect(vi.mocked(logEvent).mock.calls.map((c) => [c[1].tripBoatId, c[1].data?.uid])).toEqual([
        ["tb-a", "owner-1"],
        ["tb-a", "owner-2"],
      ]);
    });

    it("never refuses a payment landing: returns each clash with its trip boat to flag", async () => {
      const { ctx, effects } = makeCtx();
      const out = await holdTripDates(ctx, {
        tripId: TRIP.id,
        kind: "TRIP",
        expiresAt: null,
        imports: "flag",
      });
      expect(out.importClashes).toEqual([
        {
          ...clash,
          tripBoatId: "tb-a",
          tripId: TRIP.id,
          tripRef: "KOS-1042",
          boatName: "Sea Ray",
          timezone: "America/New_York",
        },
      ]);
      expect(writes.upsertTripBusy).toHaveBeenCalledTimes(2);
      // The caller flags it: no event or alert here.
      expect(logEvent).not.toHaveBeenCalled();
      expect(effects).toHaveLength(0);
    });

    it("leaves out a clash already flagged on its trip boat, so a payment doesn't flag it twice", async () => {
      vi.mocked(imports.findImportClashes).mockImplementation(async (_q, windows) =>
        windows[0].boatId === "boat-a" ? [clash, { ...clash, uid: "owner-2" }] : []
      );
      vi.mocked(imports.listFlaggedImportClashes).mockResolvedValue(
        new Set(["tb-a|owner-1:2026-07-10T16:00:00.000Z"])
      );
      const { ctx } = makeCtx();
      const out = await holdTripDates(ctx, {
        tripId: TRIP.id,
        kind: "TRIP",
        expiresAt: null,
        imports: "flag",
      });
      expect(imports.listFlaggedImportClashes).toHaveBeenCalledWith(ctx.tx, ["tb-a"]);
      expect(out.importClashes.map((c) => [c.tripBoatId, c.uid])).toEqual([["tb-a", "owner-2"]]);
      expect(logEvent).not.toHaveBeenCalled();
    });
  });
});
