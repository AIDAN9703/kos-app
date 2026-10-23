import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, SlotTakenError } from "@/shared/lib/errors";
import type { BoatCalendarFacts } from "../queries/busy-time.reads";

/** repadBoatBlocks and updateBoatBookingSettingsWithBlocks (lead decision 6a). */

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/boats/use-cases/update-boat-booking-settings", () => ({
  updateBoatBookingSettings: vi.fn(async () => undefined),
}));
vi.mock("../queries/busy-time.reads", () => ({
  findBusyConflicts: vi.fn(),
  getBoatCalendarFacts: vi.fn(),
}));
vi.mock("../queries/busy-time.writes", () => ({
  lockBlocksToRepad: vi.fn(),
  setBlockBusyUntil: vi.fn(),
}));

const reads = await import("../queries/busy-time.reads");
const writes = await import("../queries/busy-time.writes");
const { updateBoatBookingSettings } = await import(
  "@/features/boats/use-cases/update-boat-booking-settings"
);
const { repadBoatBlocks, updateBoatBookingSettingsWithBlocks } = await import("./repad-blocks");

const NOW = new Date("2026-07-01T12:00:00Z");
const ADMIN: Actor = { kind: "STAFF", userId: "user-admin", roles: ["admin"] };
const BROKER: Actor = { kind: "STAFF", userId: "user-broker", roles: ["broker"] };

const BOAT: BoatCalendarFacts = {
  boatId: "boat-a",
  name: "Sea Ray",
  ownerAccountId: "acct-1",
  turnaroundMinutes: 60,
  timezone: "America/New_York",
  operatingStartMinute: null,
  operatingEndMinute: null,
};

const at = (iso: string) => new Date(iso);

function makeCtx(actor: Actor = ADMIN) {
  const tx = { transaction: async (fn: (sp: unknown) => unknown) => fn(tx) } as unknown as Ctx["tx"];
  const ctx: Ctx = { tx, actor, now: NOW, after: () => undefined };
  return ctx;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(reads.getBoatCalendarFacts).mockResolvedValue(BOAT);
  vi.mocked(writes.setBlockBusyUntil).mockResolvedValue(undefined);
});

describe("repadBoatBlocks", () => {
  it("moves busy_until to the end plus the turnaround, and skips blocks already padded", async () => {
    vi.mocked(writes.lockBlocksToRepad).mockResolvedValue([
      {
        id: "block-1",
        kind: "MAINTENANCE",
        startsAt: at("2026-07-10T13:00:00Z"),
        endsAt: at("2026-07-10T17:00:00Z"),
        busyUntil: at("2026-07-10T17:30:00Z"),
      },
      {
        id: "block-2",
        kind: "OWNER_USE",
        startsAt: at("2026-07-12T13:00:00Z"),
        endsAt: at("2026-07-12T17:00:00Z"),
        busyUntil: at("2026-07-12T18:00:00Z"),
      },
    ]);
    const result = await repadBoatBlocks(makeCtx(), { boatId: "boat-a" });
    expect(result).toEqual({ blockIds: ["block-1"] });
    expect(writes.lockBlocksToRepad).toHaveBeenCalledWith(expect.anything(), "boat-a", NOW, 60);
    expect(writes.setBlockBusyUntil).toHaveBeenCalledTimes(1);
    expect(writes.setBlockBusyUntil).toHaveBeenCalledWith(
      expect.anything(),
      "block-1",
      at("2026-07-10T18:00:00Z")
    );
  });

  it("refuses with the rows a padded block runs into (not the block itself)", async () => {
    vi.mocked(writes.lockBlocksToRepad).mockResolvedValue([
      {
        id: "block-1",
        kind: "MAINTENANCE",
        startsAt: at("2026-07-10T13:00:00Z"),
        endsAt: at("2026-07-10T17:00:00Z"),
        busyUntil: at("2026-07-10T17:30:00Z"),
      },
    ]);
    vi.mocked(writes.setBlockBusyUntil).mockRejectedValue(new SlotTakenError([]));
    const trip = {
      boatId: "boat-a",
      startsAt: at("2026-07-10T17:45:00Z"),
      busyUntil: at("2026-07-10T22:00:00Z"),
      kind: "TRIP",
      tripRef: "KOS-1042",
    };
    vi.mocked(reads.findBusyConflicts).mockResolvedValue([
      {
        boatId: "boat-a",
        startsAt: at("2026-07-10T13:00:00Z"),
        busyUntil: at("2026-07-10T17:30:00Z"),
        kind: "MAINTENANCE",
        tripRef: null,
      },
      trip,
    ]);
    const error = await repadBoatBlocks(makeCtx(), { boatId: "boat-a" }).catch((e) => e);
    expect(error).toBeInstanceOf(SlotTakenError);
    expect((error as SlotTakenError).conflicts).toEqual([trip]);
    expect((error as SlotTakenError).message).toMatch(/runs into the next booking/);
  });

  it("is for staff who edit boats", async () => {
    await expect(repadBoatBlocks(makeCtx(BROKER), { boatId: "boat-a" })).rejects.toBeInstanceOf(
      AccessDenied
    );
    expect(writes.lockBlocksToRepad).not.toHaveBeenCalled();
  });
});

describe("updateBoatBookingSettingsWithBlocks", () => {
  it("re-pads the blocks when the turnaround is part of the change", async () => {
    vi.mocked(writes.lockBlocksToRepad).mockResolvedValue([]);
    const input = { boatId: "boat-a", patch: { turnaroundMinutes: 60 } };
    await updateBoatBookingSettingsWithBlocks(makeCtx(), input);
    expect(updateBoatBookingSettings).toHaveBeenCalledWith(expect.anything(), input);
    expect(writes.lockBlocksToRepad).toHaveBeenCalledTimes(1);
  });

  it("leaves the blocks alone otherwise", async () => {
    await updateBoatBookingSettingsWithBlocks(makeCtx(), { boatId: "boat-a", patch: { markupPercent: 20 } });
    expect(updateBoatBookingSettings).toHaveBeenCalledTimes(1);
    expect(writes.lockBlocksToRepad).not.toHaveBeenCalled();
  });
});
