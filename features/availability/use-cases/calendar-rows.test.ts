import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import { cronActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, RuleError, SlotTakenError } from "@/shared/lib/errors";
import type { BoatCalendarFacts, BusyRow } from "../queries/busy-time.reads";

/** addBlock, removeBlock, sweepExpiredHolds, revertCheckoutHold and releaseTripDates. */

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/trips/queries/trips.writes", () => ({ lockTrip: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: vi.fn(async () => "event-1") }));
// No owner was asked about these holds (owner confirmation's wording has DB tests).
vi.mock("@/features/trips/queries/owner-asks.reads", () => ({ getOwnerAskFacts: vi.fn(async () => []) }));
vi.mock("./log-expired-holds.flow", () => ({ logExpiredHoldsFlow: vi.fn(async () => undefined) }));
vi.mock("../queries/busy-time.reads", () => ({
  findBusyConflicts: vi.fn(),
  getBoatCalendarFacts: vi.fn(),
  getBlock: vi.fn(),
  listTripBusyRows: vi.fn(),
}));
vi.mock("../queries/busy-time.writes", () => ({
  deleteExpiredHolds: vi.fn(),
  deletePastBusy: vi.fn(),
  insertBlock: vi.fn(),
  deleteBlock: vi.fn(),
  setTripBusyKind: vi.fn(),
  deleteTripBusy: vi.fn(),
}));

const { lockTrip } = await import("@/features/trips/queries/trips.writes");
const { logEvent } = await import("@/features/history/log");
const reads = await import("../queries/busy-time.reads");
const writes = await import("../queries/busy-time.writes");
const { addBlock } = await import("./add-block");
const { removeBlock } = await import("./remove-block");
const { sweepExpiredHolds } = await import("./sweep-expired-holds");
const { revertCheckoutHold } = await import("./revert-checkout-hold");
const { releaseTripDates } = await import("./release-trip-dates");

const NOW = new Date("2026-07-01T12:00:00Z");
const ADMIN: Actor = { kind: "STAFF", userId: "user-admin", roles: ["admin"] };
const BROKER: Actor = { kind: "STAFF", userId: "user-broker", roles: ["broker"] };
const OWNER: Actor = {
  kind: "OWNER",
  userId: "user-owner",
  ownerAccountId: "acct-1",
  role: "MANAGER",
};
const OTHER_OWNER: Actor = {
  kind: "OWNER",
  userId: "user-x",
  ownerAccountId: "acct-2",
  role: "OWNER",
};
const GUEST: Actor = { kind: "GUEST", userId: "user-guest" };

const BOAT: BoatCalendarFacts = {
  boatId: "boat-a",
  name: "Sea Ray",
  ownerAccountId: "acct-1",
  turnaroundMinutes: 45,
  timezone: "America/New_York",
  operatingStartMinute: null,
  operatingEndMinute: null,
};

function makeCtx(actor: Actor = cronActor("test")) {
  const effects: (() => Promise<unknown>)[] = [];
  const tx = {
    transaction: async (fn: (sp: unknown) => unknown) => fn(tx),
  } as unknown as Ctx["tx"];
  const ctx: Ctx = { tx, actor, now: NOW, after: (e) => void effects.push(e) };
  return { ctx, effects };
}

function busyRow(over: Partial<BusyRow>): BusyRow {
  return {
    id: "bt-1",
    boatId: "boat-a",
    kind: "CHECKOUT_HOLD",
    tripBoatId: "tb-a",
    startsAt: new Date("2026-07-10T14:00:00Z"),
    endsAt: new Date("2026-07-10T18:00:00Z"),
    busyUntil: new Date("2026-07-10T18:30:00Z"),
    expiresAt: new Date("2026-07-01T13:00:00Z"),
    note: null,
    createdByOwnerSide: false,
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(lockTrip).mockResolvedValue({ id: "trip-1", number: 1042 } as never);
  vi.mocked(reads.getBoatCalendarFacts).mockResolvedValue(BOAT);
  vi.mocked(writes.deleteExpiredHolds).mockResolvedValue([]);
  vi.mocked(writes.insertBlock).mockResolvedValue("block-1");
});

describe("addBlock", () => {
  const input = {
    boatId: "boat-a",
    kind: "MAINTENANCE" as const,
    startsAt: new Date("2026-07-10T14:00:00Z"),
    endsAt: new Date("2026-07-10T18:00:00Z"),
    note: "  Engine service ",
  };

  it("pads the block by the boat's turnaround and logs it on the boat and its owner", async () => {
    const { ctx } = makeCtx(ADMIN);
    expect(await addBlock(ctx, input)).toEqual({ blockId: "block-1" });
    expect(writes.deleteExpiredHolds).toHaveBeenCalledWith(ctx.tx, NOW, ["boat-a"]);
    expect(vi.mocked(writes.insertBlock).mock.calls[0][1]).toEqual({
      boatId: "boat-a",
      kind: "MAINTENANCE",
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      busyUntil: new Date("2026-07-10T18:45:00Z"),
      note: "Engine service",
      userId: "user-admin",
    });
    expect(vi.mocked(logEvent).mock.calls[0][1]).toMatchObject({
      boatId: "boat-a",
      ownerAccountId: "acct-1",
      type: "boat.blocked",
      data: { blockId: "block-1", kind: "MAINTENANCE" },
    });
  });

  it("lets the boat's owner account block it, and no one else's", async () => {
    await expect(addBlock(makeCtx(OWNER).ctx, input)).resolves.toEqual({ blockId: "block-1" });
    await expect(addBlock(makeCtx(OTHER_OWNER).ctx, input)).rejects.toBeInstanceOf(AccessDenied);
    await expect(addBlock(makeCtx(BROKER).ctx, input)).rejects.toBeInstanceOf(AccessDenied);
    await expect(addBlock(makeCtx(GUEST).ctx, input)).rejects.toBeInstanceOf(AccessDenied);
  });

  it("refuses a backwards or finished block, and a boat that isn't there", async () => {
    const { ctx } = makeCtx(ADMIN);
    const backwards = await addBlock(ctx, { ...input, endsAt: input.startsAt }).catch((e) => e);
    expect(backwards).toBeInstanceOf(RuleError);
    expect((backwards as RuleError).violations[0].code).toBe("BAD_RANGE");
    const past = await addBlock(ctx, {
      ...input,
      startsAt: new Date("2026-06-01T10:00:00Z"),
      endsAt: new Date("2026-06-01T12:00:00Z"),
    }).catch((e) => e);
    expect((past as RuleError).violations[0].code).toBe("IN_PAST");
    vi.mocked(reads.getBoatCalendarFacts).mockResolvedValueOnce(null);
    await expect(addBlock(ctx, input)).rejects.toMatchObject({ status: 404 });
    expect(writes.insertBlock).not.toHaveBeenCalled();
  });

  it("says what's there when the time is taken", async () => {
    vi.mocked(writes.insertBlock).mockRejectedValueOnce(new SlotTakenError([]));
    const conflict = {
      boatId: "boat-a",
      startsAt: input.startsAt,
      busyUntil: input.endsAt,
      kind: "TRIP",
      tripRef: "KOS-1001",
    };
    vi.mocked(reads.findBusyConflicts).mockResolvedValueOnce([conflict]);
    const error = await addBlock(makeCtx(ADMIN).ctx, input).catch((e) => e);
    expect(error).toBeInstanceOf(SlotTakenError);
    expect(error.message).toBe("Sea Ray is already busy at that time.");
    expect(error.conflicts).toEqual([conflict]);
    expect(logEvent).not.toHaveBeenCalled();
  });
});

describe("removeBlock", () => {
  const block = {
    ...busyRow({ id: "block-1", kind: "OWNER_USE", tripBoatId: null, expiresAt: null }),
    ownerAccountId: "acct-1",
    boatName: "Sea Ray",
    timezone: "America/New_York",
    createdByUserId: "user-owner-2",
    createdByOwnerSide: true,
  };
  const staffBlock = {
    ...block,
    kind: "MAINTENANCE" as const,
    createdByUserId: "user-admin",
    createdByOwnerSide: false,
  };

  it("deletes the block and logs boat.unblocked", async () => {
    vi.mocked(reads.getBlock).mockResolvedValue(block);
    vi.mocked(writes.deleteBlock).mockResolvedValue(block);
    await removeBlock(makeCtx(OWNER).ctx, { blockId: "block-1" });
    expect(writes.deleteBlock).toHaveBeenCalledWith(expect.anything(), "block-1");
    expect(vi.mocked(logEvent).mock.calls[0][1]).toMatchObject({
      type: "boat.unblocked",
      ownerAccountId: "acct-1",
    });
  });

  it("refuses another owner, and a block that isn't there", async () => {
    vi.mocked(reads.getBlock).mockResolvedValue(block);
    await expect(
      removeBlock(makeCtx(OTHER_OWNER).ctx, { blockId: "block-1" })
    ).rejects.toBeInstanceOf(AccessDenied);
    vi.mocked(reads.getBlock).mockResolvedValue(null);
    await expect(removeBlock(makeCtx(ADMIN).ctx, { blockId: "block-1" })).rejects.toMatchObject({
      status: 404,
    });
    expect(writes.deleteBlock).not.toHaveBeenCalled();
  });

  it("keeps a block staff set from the owner side; staff may remove it", async () => {
    vi.mocked(reads.getBlock).mockResolvedValue(staffBlock);
    vi.mocked(writes.deleteBlock).mockResolvedValue(staffBlock);
    await expect(removeBlock(makeCtx(OWNER).ctx, { blockId: "block-1" })).rejects.toMatchObject({
      name: "AccessDenied",
      status: 403,
    });
    expect(writes.deleteBlock).not.toHaveBeenCalled();
    await removeBlock(makeCtx(ADMIN).ctx, { blockId: "block-1" });
    expect(writes.deleteBlock).toHaveBeenCalledWith(expect.anything(), "block-1");
  });

  it("lets an owner remove a block they made", async () => {
    const own = { ...staffBlock, createdByUserId: "user-owner" };
    vi.mocked(reads.getBlock).mockResolvedValue(own);
    vi.mocked(writes.deleteBlock).mockResolvedValue(own);
    await removeBlock(makeCtx(OWNER).ctx, { blockId: "block-1" });
    expect(writes.deleteBlock).toHaveBeenCalledTimes(1);
  });
});

describe("sweepExpiredHolds", () => {
  it("deletes expired holds with one event per trip, then rows already past", async () => {
    vi.mocked(writes.deleteExpiredHolds).mockResolvedValue([
      {
        tripBoatId: "tb-1",
        tripId: "trip-b",
        boatId: "boat-1",
        kind: "QUOTE_HOLD",
        expiresAt: NOW,
      },
      {
        tripBoatId: "tb-2",
        tripId: "trip-b",
        boatId: "boat-2",
        kind: "QUOTE_HOLD",
        expiresAt: NOW,
      },
      {
        tripBoatId: "tb-3",
        tripId: "trip-a",
        boatId: "boat-1",
        kind: "CHECKOUT_HOLD",
        expiresAt: NOW,
      },
    ]);
    vi.mocked(writes.deletePastBusy).mockResolvedValue(4);
    const { ctx } = makeCtx();
    expect(await sweepExpiredHolds(ctx, {})).toEqual({ expired: 3, past: 4 });
    expect(writes.deleteExpiredHolds).toHaveBeenCalledWith(ctx.tx, NOW);
    const logged = vi.mocked(logEvent).mock.calls.map((c) => c[1]);
    expect(logged.map((e) => [e.tripId, e.type])).toEqual([
      ["trip-a", "trip.hold_expired"],
      ["trip-b", "trip.hold_expired"],
    ]);
    expect(logged[1].data).toMatchObject({ tripBoatIds: ["tb-1", "tb-2"] });
  });
});

describe("revertCheckoutHold", () => {
  it("turns a checkout hold with time left back into a quote hold, deletes a lapsed one", async () => {
    vi.mocked(reads.listTripBusyRows).mockResolvedValue([
      busyRow({
        tripBoatId: "tb-a",
        boatId: "boat-a",
        expiresAt: new Date("2026-07-02T12:00:00Z"),
      }),
      busyRow({
        tripBoatId: "tb-b",
        boatId: "boat-b",
        expiresAt: new Date("2026-07-01T11:00:00Z"),
      }),
      busyRow({ tripBoatId: "tb-c", boatId: "boat-c", kind: "QUOTE_HOLD" }),
    ]);
    const { ctx } = makeCtx();
    await revertCheckoutHold(ctx, { tripId: "trip-1" });
    expect(lockTrip).toHaveBeenCalledWith(ctx.tx, "trip-1");
    expect(writes.setTripBusyKind).toHaveBeenCalledWith(
      ctx.tx,
      ["tb-a"],
      "QUOTE_HOLD",
      new Date("2026-07-02T12:00:00Z")
    );
    expect(writes.deleteTripBusy).toHaveBeenCalledWith(ctx.tx, ["tb-b"]);
    expect(writes.setTripBusyKind).toHaveBeenCalledTimes(1);
    expect(writes.deleteTripBusy).toHaveBeenCalledTimes(1);
    expect(vi.mocked(logEvent).mock.calls[0][1]).toMatchObject({
      tripId: "trip-1",
      type: "trip.hold_expired",
      data: { tripBoatIds: ["tb-b"] },
    });
  });
});

describe("releaseTripDates", () => {
  beforeEach(() => {
    vi.mocked(reads.listTripBusyRows).mockResolvedValue([
      busyRow({ tripBoatId: "tb-a" }),
      busyRow({ tripBoatId: "tb-b", kind: "TRIP", expiresAt: null }),
    ]);
  });

  it("deletes every row of the trip", async () => {
    const { ctx } = makeCtx();
    await releaseTripDates(ctx, { tripId: "trip-1" });
    expect(writes.deleteTripBusy).toHaveBeenCalledWith(ctx.tx, ["tb-a", "tb-b"]);
  });

  it("deletes only the trip's own rows among the ones asked for", async () => {
    const { ctx } = makeCtx();
    await releaseTripDates(ctx, { tripId: "trip-1", tripBoatIds: ["tb-b", "tb-elsewhere"] });
    expect(writes.deleteTripBusy).toHaveBeenCalledWith(ctx.tx, ["tb-b"]);
  });
});
