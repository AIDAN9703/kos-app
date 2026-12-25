import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";

/**
 * The use cases' own check on a boat's money (staff roles spec, money 4), the
 * second line behind the doors: for a staff login whose roles lack the
 * statement (no such role yet, so it's withheld from an admin in
 * requireActorCan), setBoatRates and the booking settings' markup and
 * cleaning fee are refused before anything is read or written; an admin
 * gets through to the boat's lock as today. The database is never reached:
 * the lock stands in for it and says when it was.
 */

const mocks = vi.hoisted(() => ({
  /** Statements the actor is treated as not holding. */
  withheld: {} as Record<string, string[]>,
  lockBoat: vi.fn(),
  replaceRates: vi.fn(),
  updateBoatBookingColumns: vi.fn(),
  logEvent: vi.fn(),
}));

/** Thrown by the boat's lock: the permission checks let the change through. */
class ReachedTheBoat extends Error {}

vi.mock("@/shared/lib/auth/actor", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/shared/lib/auth/actor")>();
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    ...real,
    requireActorCan: (...args: Parameters<typeof real.requireActorCan>) => {
      const [, asked, message] = args;
      const withheld = Object.entries(asked).some(([key, actions]) =>
        (actions as string[]).some((a) => mocks.withheld[key]?.includes(a))
      );
      if (withheld) throw new Denied(message, 403);
      real.requireActorCan(...args);
    },
  };
});
vi.mock("../queries/boat-rates.writes", () => ({
  lockBoat: mocks.lockBoat,
  replaceRates: mocks.replaceRates,
  updateBoatBookingColumns: mocks.updateBoatBookingColumns,
  approveListing: vi.fn(),
}));
vi.mock("../queries/boat-rates.reads", () => ({ getRates: vi.fn() }));
vi.mock("../queries/boat-busy.reads", () => ({
  getRegionAndTurnaround: vi.fn(),
  tripBusyToRepad: vi.fn(),
  openTripsOn: vi.fn(),
  blocksAhead: vi.fn(),
}));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({ getPolicy: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: mocks.logEvent }));
vi.mock("@/features/trips/queries/trips.writes", () => ({
  lockTrip: vi.fn(),
  updateTrip: vi.fn(),
  markFiguresStaleForBoat: vi.fn(),
}));
vi.mock("@/features/availability/use-cases/move-trip-boat-busy", () => ({
  moveTripBoatBusy: vi.fn(),
}));
vi.mock("@/features/settings/use-cases/region-guard", () => ({ assertRegionTakesNew: vi.fn() }));

const { setBoatRates } = await import("./set-boat-rates");
const { updateBoatBookingSettings } = await import("./update-boat-booking-settings");

const tx = { name: "tx" } as unknown as Tx;
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const ctx = (): Ctx => ({ tx, actor: admin, now: new Date(), after: () => {} });
const BOAT = "6a1f0c2e-1d4b-4c8e-9f3a-2b5c7d9e0f11";

/** The refusal's message, or the lock's stand-in when the checks let it through. */
async function outcome(work: Promise<unknown>): Promise<string> {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  if (error instanceof ReachedTheBoat) return "reached the boat";
  if (error instanceof AccessDenied) return error.message;
  throw error;
}

const nothingWritten = () => {
  expect(mocks.lockBoat).not.toHaveBeenCalled();
  expect(mocks.replaceRates).not.toHaveBeenCalled();
  expect(mocks.updateBoatBookingColumns).not.toHaveBeenCalled();
  expect(mocks.logEvent).not.toHaveBeenCalled();
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.withheld = {};
  mocks.lockBoat.mockRejectedValue(new ReachedTheBoat());
});

describe("setBoatRates", () => {
  const rates = () => setBoatRates(ctx(), { boatId: BOAT, rates: [] });
  const refusal = "Only an admin can change a boat's rates or the owner's nets.";

  it("refuses staff without boat:edit-rates, or without seeing the nets, before the boat is read", async () => {
    const withholds: Record<string, string[]>[] = [
      { boat: ["edit-rates"] },
      { trip: ["view-economics"] },
    ];
    for (const withheld of withholds) {
      mocks.withheld = withheld;
      expect(await outcome(rates())).toBe(refusal);
    }
    nothingWritten();
  });

  it("lets an admin through, as today", async () => {
    expect(await outcome(rates())).toBe("reached the boat");
  });
});

describe("updateBoatBookingSettings", () => {
  const save = (patch: Record<string, unknown>) =>
    updateBoatBookingSettings(ctx(), { boatId: BOAT, patch });
  const refusal = "Only an admin can change a boat's rates, margin or cleaning fee.";

  it("refuses the markup and the cleaning fee to staff without boat:edit-rates", async () => {
    mocks.withheld = { boat: ["edit-rates"] };
    expect(await outcome(save({ markupPercent: 30 }))).toBe(refusal);
    expect(await outcome(save({ cleaningFeeCents: 15_000 }))).toBe(refusal);
    expect(await outcome(save({ instantBook: true, markupPercent: 30 }))).toBe(refusal);
    nothingWritten();
  });

  it("leaves them the rest of the settings (boat:edit)", async () => {
    mocks.withheld = { boat: ["edit-rates"] };
    expect(await outcome(save({ instantBook: true }))).toBe("reached the boat");
  });

  it("lets an admin change the markup, as today", async () => {
    expect(await outcome(save({ markupPercent: 30 }))).toBe("reached the boat");
  });
});
