import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

const mocks = vi.hoisted(() => ({
  lockRegion: vi.fn(),
  setRegionActiveRow: vi.fn(),
  countLiveBoats: vi.fn(),
  logEvent: vi.fn(),
}));
vi.mock("@/features/settings/queries/regions.writes", () => ({
  lockRegion: mocks.lockRegion,
  setRegionActiveRow: mocks.setRegionActiveRow,
}));
vi.mock("@/features/settings/queries/regions.reads", () => ({ countLiveBoats: mocks.countLiveBoats }));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));

const { setRegionActive } = await import("./set-region-active");

const tx = { name: "tx" } as unknown as Tx;
const ctx = (actor: Actor): Ctx => ({ tx, actor, now: new Date(), after: () => {} });
const superAdmin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin", "superadmin"] };
const admin: Actor = { kind: "STAFF", userId: "admin-2", roles: ["admin"] };
const broker: Actor = { kind: "STAFF", userId: "broker-1", roles: ["broker"] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.countLiveBoats.mockResolvedValue(0);
});

describe("setRegionActive", () => {
  it("turns an empty region off and logs settings.changed on the super admin", async () => {
    mocks.lockRegion.mockResolvedValue({ id: "greece", name: "Greece", isActive: true });
    await expect(setRegionActive(ctx(superAdmin), { regionId: "greece", active: false })).resolves.toEqual({
      changed: true,
    });
    expect(mocks.setRegionActiveRow).toHaveBeenCalledWith(tx, "greece", false);
    expect(mocks.logEvent).toHaveBeenCalledWith(expect.anything(), {
      subjectUserId: "admin-1",
      type: "settings.changed",
      summary: "Settings changed: Greece turned off",
      before: { region: "greece", isActive: true },
      after: { region: "greece", isActive: false },
    });
  });

  it("turns a region on without counting its boats", async () => {
    mocks.lockRegion.mockResolvedValue({ id: "greece", name: "Greece", isActive: false });
    await setRegionActive(ctx(superAdmin), { regionId: "greece", active: true });
    expect(mocks.countLiveBoats).not.toHaveBeenCalled();
    expect(mocks.setRegionActiveRow).toHaveBeenCalledWith(tx, "greece", true);
  });

  it("keeps a region with live boats on", async () => {
    mocks.lockRegion.mockResolvedValue({ id: "miami", name: "Miami", isActive: true });
    mocks.countLiveBoats.mockResolvedValue(156);
    const run = setRegionActive(ctx(superAdmin), { regionId: "miami", active: false });
    await expect(run).rejects.toBeInstanceOf(UserFacingError);
    await expect(run).rejects.toThrow("Miami has 156 live boats.");
    expect(mocks.setRegionActiveRow).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("changes and logs nothing when the region already is that way", async () => {
    mocks.lockRegion.mockResolvedValue({ id: "miami", name: "Miami", isActive: true });
    await expect(setRegionActive(ctx(superAdmin), { regionId: "miami", active: true })).resolves.toEqual({
      changed: false,
    });
    expect(mocks.setRegionActiveRow).not.toHaveBeenCalled();
    expect(mocks.logEvent).not.toHaveBeenCalled();
  });

  it("is for super admins, and a region that isn't there is not found", async () => {
    for (const actor of [broker, admin]) {
      await expect(
        setRegionActive(ctx(actor), { regionId: "greece", active: false })
      ).rejects.toBeInstanceOf(AccessDenied);
    }
    mocks.lockRegion.mockResolvedValue(null);
    await expect(setRegionActive(ctx(superAdmin), { regionId: "greece", active: false })).rejects.toThrow(
      "There's no region by that name."
    );
  });
});
