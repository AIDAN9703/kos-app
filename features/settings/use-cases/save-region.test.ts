import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  lockRegion: vi.fn(),
  insertRegion: vi.fn(),
  updateRegion: vi.fn(),
  getRegionIdsAndNextOrder: vi.fn(),
  countRegionUse: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("@/features/settings/queries/regions.writes", () => ({
  lockRegion: mocks.lockRegion,
  insertRegion: mocks.insertRegion,
  updateRegion: mocks.updateRegion,
}));
vi.mock("@/features/settings/queries/regions.reads", () => ({
  getRegionIdsAndNextOrder: mocks.getRegionIdsAndNextOrder,
  countRegionUse: mocks.countRegionUse,
}));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { saveRegion } = await import("./save-region");

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const superAdmin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin", "superadmin"] };
const admin: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin"] };

const chicago = {
  id: "chicago",
  name: "Chicago",
  timezone: "America/Chicago",
  isActive: true,
  sortOrder: 2,
  seasonFrom: 5,
  seasonTo: 9,
};
const change = {
  regionId: "chicago",
  name: "Chicago",
  timezone: "America/Chicago",
  seasonFrom: 5,
  seasonTo: 9,
};
const added = {
  regionId: null,
  name: "Dominican Republic",
  timezone: "America/Santo_Domingo",
  seasonFrom: null,
  seasonTo: null,
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.lockRegion.mockResolvedValue(chicago);
  mocks.countRegionUse.mockResolvedValue({ boatCount: 0, tripCount: 0 });
  mocks.getRegionIdsAndNextOrder.mockResolvedValue({ ids: ["miami", "chicago"], nextOrder: 5 });
});

describe("saveRegion", () => {
  it("adds a region after the others, with an id from its name, and logs it", async () => {
    await expect(saveRegion(ctx(superAdmin), added)).resolves.toEqual({
      regionId: "dominican-republic",
      changed: true,
    });
    expect(mocks.insertRegion).toHaveBeenCalledWith(tx, {
      id: "dominican-republic",
      name: "Dominican Republic",
      timezone: "America/Santo_Domingo",
      seasonFrom: null,
      seasonTo: null,
      sortOrder: 5,
    });
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        subjectUserId: "admin-1",
        summary: "Settings changed: Dominican Republic added to the regions",
      })
    );
  });

  it("never takes an id another region has, and needs a name with letters", async () => {
    await saveRegion(ctx(superAdmin), { ...added, name: "Miami!" });
    expect(mocks.insertRegion).toHaveBeenCalledWith(tx, expect.objectContaining({ id: "miami-2" }));
    await expect(saveRegion(ctx(superAdmin), { ...added, name: "Μύκονος" })).rejects.toBeInstanceOf(
      InvalidFields
    );
  });

  it("renames a region and changes its months, keeping its id", async () => {
    await saveRegion(ctx(superAdmin), { ...change, name: "Lake Michigan", seasonTo: 10 });
    expect(mocks.updateRegion).toHaveBeenCalledWith(
      tx,
      "chicago",
      expect.objectContaining({ name: "Lake Michigan", seasonFrom: 5, seasonTo: 10 })
    );
    expect(mocks.updateRegion.mock.calls[0][2]).not.toHaveProperty("id");
    expect(mocks.logEvent).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        summary: "Settings changed: Chicago, renamed Lake Michigan, season: May to October",
      })
    );
  });

  it("changes and logs nothing when nothing changed", async () => {
    await expect(saveRegion(ctx(superAdmin), change)).resolves.toEqual({
      regionId: "chicago",
      changed: false,
    });
    expect(mocks.updateRegion).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("keeps the time zone of a region that has a boat or a trip", async () => {
    const moved = { ...change, timezone: "America/New_York" };
    for (const use of [
      { boatCount: 1, tripCount: 0 },
      { boatCount: 0, tripCount: 1 },
    ]) {
      mocks.countRegionUse.mockResolvedValue(use);
      await expect(saveRegion(ctx(superAdmin), moved)).rejects.toMatchObject({
        fieldErrors: {
          timezone: [expect.stringContaining("Fixed once a region has boats or trips")],
        },
      });
    }
    expect(mocks.updateRegion).not.toHaveBeenCalled();

    mocks.countRegionUse.mockResolvedValue({ boatCount: 0, tripCount: 0 });
    await saveRegion(ctx(superAdmin), moved);
    expect(mocks.updateRegion).toHaveBeenCalledWith(
      tx,
      "chicago",
      expect.objectContaining({ timezone: "America/New_York" })
    );
  });

  it("is for super admins, and a region that isn't there is not found", async () => {
    await expect(saveRegion(ctx(admin), change)).rejects.toBeInstanceOf(AccessDenied);
    mocks.lockRegion.mockResolvedValue(null);
    await expect(saveRegion(ctx(superAdmin), change)).rejects.toThrow(
      "There's no region by that name."
    );
  });
});
