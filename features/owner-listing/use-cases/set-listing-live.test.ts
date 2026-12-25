import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({
  lockBoat: vi.fn(),
  updateBoatBookingColumns: vi.fn(),
  getHiddenBy: vi.fn(),
  logEvent: vi.fn(),
  assertRegionTakesNew: vi.fn(),
}));
vi.mock("@/features/boats/queries/boat-rates.writes", () => ({
  lockBoat: m.lockBoat,
  updateBoatBookingColumns: m.updateBoatBookingColumns,
}));
vi.mock("@/features/boats/queries/boat-visibility.reads", () => ({ getHiddenBy: m.getHiddenBy }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/settings/use-cases", () => ({ assertRegionTakesNew: m.assertRegionTakesNew }));

const { setListingLive } = await import("./set-listing-live");

const owner = { kind: "OWNER", userId: "u1", ownerAccountId: "o1", role: "MANAGER" } as Actor;
const run = (live: boolean, actor: Actor = owner) =>
  setListingLive(
    { tx: {} as Tx, actor, now: new Date("2026-12-25T15:00:00Z"), after: () => undefined } as Ctx,
    { boatId: "b1", live }
  );

const hidden = {
  id: "b1",
  name: "Sea Ray",
  ownerAccountId: "o1",
  listingStatus: "APPROVED",
  regionId: "miami" as string | null,
  locationLabel: "Marina Uno" as string | null,
  active: false,
};

beforeEach(() => {
  vi.resetAllMocks();
  m.lockBoat.mockResolvedValue(hidden);
  m.getHiddenBy.mockResolvedValue(new Map([["b1", "OWNER"]]));
  m.updateBoatBookingColumns.mockImplementation(async (_tx, _id, patch: { active: boolean }) => ({
    before: { active: !patch.active },
    after: patch,
  }));
});

describe("the owner's Hide and Show listing", () => {
  it("hides a live one, and puts it in the boat's history as the owner's doing", async () => {
    m.lockBoat.mockResolvedValue({ ...hidden, active: true });
    await run(false);
    expect(m.updateBoatBookingColumns).toHaveBeenCalledWith({}, "b1", { active: false });
    expect(m.logEvent.mock.calls[0][1]).toMatchObject({
      boatId: "b1",
      summary: "The owner took Sea Ray off the site",
      after: { active: false },
    });
    expect(m.assertRegionTakesNew).not.toHaveBeenCalled();
  });

  it("puts back one the owner hid, once its region takes boats and it leaves from somewhere", async () => {
    await run(true);
    expect(m.assertRegionTakesNew).toHaveBeenCalledWith({}, "miami", "boats", "public");
    expect(m.updateBoatBookingColumns).toHaveBeenCalledWith({}, "b1", { active: true });

    m.updateBoatBookingColumns.mockClear();
    m.assertRegionTakesNew.mockRejectedValueOnce(new Error("KOS isn't taking new boats there"));
    await expect(run(true)).rejects.toThrow("isn't taking new boats");
    m.lockBoat.mockResolvedValue({ ...hidden, locationLabel: "N/A" });
    await expect(run(true)).rejects.toThrow("Set where the boat leaves from");
    m.lockBoat.mockResolvedValue({ ...hidden, regionId: null });
    await expect(run(true)).rejects.toThrow("needs a region");
    expect(m.updateBoatBookingColumns).not.toHaveBeenCalled();
  });

  it("leaves one the KOS team took off to the team", async () => {
    m.getHiddenBy.mockResolvedValue(new Map([["b1", "TEAM"]]));
    await expect(run(true)).rejects.toThrow("The KOS team took this boat off the site");
    expect(m.updateBoatBookingColumns).not.toHaveBeenCalled();
  });

  it("refuses a new listing, someone else's boat, and anyone but the owner", async () => {
    m.lockBoat.mockResolvedValue({ ...hidden, listingStatus: "IN_REVIEW" });
    await expect(run(true)).rejects.toThrow("The KOS team turns a new listing on");
    m.lockBoat.mockResolvedValue({ ...hidden, ownerAccountId: "o2" });
    await expect(run(true)).rejects.toThrow("isn't yours");
    await expect(run(true, { kind: "GUEST", userId: "u9" } as unknown as Actor)).rejects.toThrow(
      "Only the boat's owner"
    );
    expect(m.updateBoatBookingColumns).not.toHaveBeenCalled();
  });

  it("does nothing when it's already so", async () => {
    await run(false);
    expect(m.updateBoatBookingColumns).not.toHaveBeenCalled();
    expect(m.logEvent).not.toHaveBeenCalled();
  });
});
