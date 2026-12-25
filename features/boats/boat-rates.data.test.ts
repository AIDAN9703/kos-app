import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoatBookingPatch } from "@/features/boats/queries/boat-rates.writes";
import { InvalidFields } from "@/shared/lib/errors";

/**
 * The boats' region at the door: the Boats list's bulk move (one transaction per boat, one that
 * can't move named with why), and the zone an insurance date is read on.
 */

const m = vi.hoisted(() => ({
  assertCan: vi.fn(),
  assertRegionTakesNew: vi.fn(),
  getBoatStates: vi.fn(),
  save: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({ getPolicy: vi.fn() }));
vi.mock("@/features/availability/queries/busy-time.reads", () => ({
  getBoatCalendarFacts: async () => ({ timezone: "America/New_York" }),
}));
vi.mock("@/features/availability/use-cases", () => ({
  updateBoatBookingSettingsWithBlocks: m.save,
}));
vi.mock("@/features/boats/queries/boat-rates.reads", () => ({
  getRates: vi.fn(),
  getBoatStates: m.getBoatStates,
}));
vi.mock("@/features/boats/use-cases", () => ({}));
vi.mock("@/features/settings/queries/regions.reads", () => ({
  getRegionTimezone: async (_q: unknown, id: string) =>
    id === "dominican-republic" ? "America/Santo_Domingo" : null,
}));
vi.mock("@/features/settings/use-cases/region-guard", () => ({
  assertRegionTakesNew: m.assertRegionTakesNew,
}));
vi.mock("@/features/trips/queries/trip-boats.reads", () => ({ getBoatRuleFacts: vi.fn() }));
vi.mock("@/shared/lib/use-case", () => ({
  runUseCase: (uc: (ctx: unknown, input: unknown) => unknown, input: unknown, actor: unknown) =>
    uc({ actor }, input),
}));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ assertCan: m.assertCan, can: () => true }));

const { putBoatsLive, saveBoatBookingSettings, setBoatsRegion } = await import("./boat-rates.data");

const uuid = (n: number) => `5b0f3a2e-8f9c-4d1a-9a57-00000000000${n}`;
const regionId = "dominican-republic";

beforeEach(() => {
  vi.clearAllMocks();
  m.assertCan.mockResolvedValue({ id: "admin-1", roles: ["admin"], isStaff: true });
  m.assertRegionTakesNew.mockResolvedValue(undefined);
  m.save.mockResolvedValue(undefined);
  m.getBoatStates.mockResolvedValue(
    new Map([
      [uuid(1), { name: "Sea Ray", regionId: "miami" }],
      [uuid(2), { name: "Bayliner", regionId: null }],
      [uuid(3), { name: "Azimut", regionId }],
    ])
  );
});

describe("setBoatsRegion", () => {
  it("moves each boat on its own, once, and leaves one already there alone", async () => {
    const boatIds = [uuid(1), uuid(2), uuid(3), uuid(1)];
    expect(await setBoatsRegion({ boatIds, regionId })).toEqual({ changed: 2, failed: [] });
    expect(m.assertCan).toHaveBeenCalledWith({ boat: ["edit"] });
    expect(m.save.mock.calls.map(([, input]) => input)).toEqual([
      { boatId: uuid(1), patch: { regionId } },
      { boatId: uuid(2), patch: { regionId } },
    ]);
  });

  it("names a boat that can't move, with why, and moves the rest", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    m.save
      .mockRejectedValueOnce(
        new InvalidFields({ regionId: ["Close these trips first: KOS-1042."] })
      )
      .mockRejectedValueOnce(new Error("connection lost"))
      .mockResolvedValueOnce(undefined);
    m.getBoatStates.mockResolvedValue(
      new Map([1, 2, 3].map((n) => [uuid(n), { name: `Boat ${n}`, regionId: "miami" }]))
    );
    expect(await setBoatsRegion({ boatIds: [uuid(1), uuid(2), uuid(3)], regionId })).toEqual({
      changed: 1,
      failed: [
        { boatId: uuid(1), name: "Boat 1", error: "Close these trips first: KOS-1042." },
        { boatId: uuid(2), name: "Boat 2", error: "Couldn't change this boat. Try again." },
      ],
    });
  });

  it("refuses them all for a region that takes no boats, or an empty pick", async () => {
    m.assertRegionTakesNew.mockRejectedValue(new InvalidFields({ regionId: ["It's off."] }));
    await expect(setBoatsRegion({ boatIds: [uuid(1)], regionId })).rejects.toMatchObject({
      fieldErrors: { regionId: ["It's off."] },
    });
    await expect(setBoatsRegion({ boatIds: [], regionId })).rejects.toMatchObject({
      fieldErrors: { boatIds: ["Pick at least one boat."] },
    });
    expect(m.save).not.toHaveBeenCalled();
  });
});

describe("putBoatsLive", () => {
  const boat = { regionId: "miami", active: false, awaitingSetup: false, hasRate: true };

  it("puts the hidden ones on the site, and leaves an owner's listing and one with no rate to their pages", async () => {
    m.getBoatStates.mockResolvedValue(
      new Map([
        [uuid(1), { ...boat, name: "Sea Ray" }],
        [uuid(2), { ...boat, name: "Bayliner", active: true }],
        [uuid(3), { ...boat, name: "Azimut", hasRate: false }],
        [uuid(4), { ...boat, name: "Regal", awaitingSetup: true }],
        [uuid(5), { ...boat, name: "Wellcraft" }],
        [uuid(6), { ...boat, name: "Chaparral", hiddenBy: "OWNER" }],
        [uuid(7), { ...boat, name: "Formula", hiddenBy: "UNKNOWN" }],
        [uuid(8), { ...boat, name: "Cobalt", hiddenBy: "TEAM" }],
      ])
    );
    const noPlace = "Set where the boat leaves from before it goes live.";
    m.save
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new InvalidFields({ locationLabel: [noPlace] }, noPlace));
    expect(await putBoatsLive({ boatIds: [1, 2, 3, 4, 5, 6, 7, 8].map(uuid) })).toEqual({
      changed: 2,
      failed: [
        {
          boatId: uuid(3),
          name: "Azimut",
          error: "It has no rate. Add one, or put it live from its page.",
        },
        {
          boatId: uuid(4),
          name: "Regal",
          error: "Its owner listed it. Look it over on its page first.",
        },
        { boatId: uuid(5), name: "Wellcraft", error: noPlace },
        {
          boatId: uuid(6),
          name: "Chaparral",
          error: "Its owner took it off the site. Check with them, then put it live from its page.",
        },
        {
          boatId: uuid(7),
          name: "Formula",
          error:
            "Its owner may have taken it off the site. Check with them, then put it live from its page.",
        },
      ],
    });
    expect(m.save.mock.calls.map(([, input]) => input)).toEqual([
      { boatId: uuid(1), patch: { active: true } },
      { boatId: uuid(5), patch: { active: true } },
      { boatId: uuid(8), patch: { active: true } },
    ]);
  });
});

describe("saveBoatBookingSettings", () => {
  const saved = async (patch: Record<string, unknown>) => {
    await saveBoatBookingSettings({ boatId: uuid(1), patch });
    return (m.save.mock.calls[0][1] as { patch: BoatBookingPatch }).patch;
  };

  it("ends the insurance on the boat's clock", async () => {
    expect(await saved({ insuranceExpiry: "2027-01-31" })).toEqual({
      insuranceExpiry: new Date("2027-02-01T04:59:59Z"),
    });
  });

  it("ends it on the new region's clock when both are saved together", async () => {
    expect(await saved({ insuranceExpiry: "2027-01-31", regionId })).toEqual({
      regionId,
      insuranceExpiry: new Date("2027-02-01T03:59:59Z"),
    });
  });
});
