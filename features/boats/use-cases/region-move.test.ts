import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError, InvalidFields } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import type { OpenTripOnBoat } from "../queries/boat-busy.reads";
import type { BoatBookingPatch, LockedBoat } from "../queries/boat-rates.writes";

/**
 * A boat's move to another region (updateBoatBookingSettings): which trips go with it, what
 * refuses it, the insurance's day, and the locks. And what turning a boat on needs.
 */

const ZONES: Record<string, { name: string; timezone: string }> = {
  miami: { name: "Miami", timezone: "America/New_York" },
  hamptons: { name: "The Hamptons", timezone: "America/New_York" },
  bahamas: { name: "Bahamas", timezone: "America/Nassau" },
  chicago: { name: "Chicago", timezone: "America/Chicago" },
  "dominican-republic": { name: "Dominican Republic", timezone: "America/Santo_Domingo" },
};

const m = vi.hoisted(() => ({
  steps: [] as string[],
  now: vi.fn(),
  openTripsOn: vi.fn(),
  blocksAhead: vi.fn(),
  tripBusyToRepad: vi.fn(),
  lockBoat: vi.fn(),
  updateBoatBookingColumns: vi.fn(),
  lockTrip: vi.fn(),
  updateTrip: vi.fn(),
  markFiguresStaleForBoat: vi.fn(),
  assertRegionTakesNew: vi.fn(),
  logEvent: vi.fn(),
}));

vi.mock("../queries/boat-busy.reads", () => ({
  getRegionAndTurnaround: m.now,
  openTripsOn: m.openTripsOn,
  blocksAhead: m.blocksAhead,
  tripBusyToRepad: m.tripBusyToRepad,
}));
vi.mock("../queries/boat-rates.writes", () => ({
  lockBoat: m.lockBoat,
  updateBoatBookingColumns: m.updateBoatBookingColumns,
  replaceRates: vi.fn(),
  approveListing: vi.fn(),
}));
vi.mock("../queries/boat-rates.reads", () => ({ getRates: vi.fn() }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({ getPolicy: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: m.logEvent }));
vi.mock("@/features/trips/queries/trips.writes", () => ({
  lockTrip: m.lockTrip,
  updateTrip: m.updateTrip,
  markFiguresStaleForBoat: m.markFiguresStaleForBoat,
}));
vi.mock("@/features/availability/use-cases/move-trip-boat-busy", () => ({
  moveTripBoatBusy: vi.fn(),
}));
vi.mock("@/features/settings/use-cases/region-guard", () => ({
  assertRegionTakesNew: m.assertRegionTakesNew,
}));
vi.mock("@/features/settings/queries/regions.reads", () => ({
  getRegionTimezone: async (_q: unknown, id: string) => ZONES[id]?.timezone ?? null,
  getRegionStates: async (_q: unknown, ids: string[]) =>
    new Map(ids.map((id) => [id, { name: ZONES[id].name, isActive: true }])),
}));

const { insuranceOnNewClock, moveBlocker } = await import("./region-move");
const { updateBoatBookingSettings } = await import("./update-boat-booking-settings");

const NOW = new Date("2026-12-25T15:00:00Z");
const BOAT = "6a1f0c2e-1d4b-4c8e-9f3a-2b5c7d9e0f11";
const admin: Actor = { kind: "STAFF", userId: "admin-1", roles: ["admin"] };
const ctx = (): Ctx => ({ tx: {} as Tx, actor: admin, now: NOW, after: () => undefined });

const at = (iso: string) => new Date(iso);
const WINTER = { startsAt: at("2027-01-10T15:00:00Z"), endsAt: at("2027-01-10T19:00:00Z") };
/** New York and Santo Domingo show the same time in July. */
const SUMMER = { startsAt: at("2027-07-10T14:00:00Z"), endsAt: at("2027-07-10T18:00:00Z") };

const trip = (o: Partial<OpenTripOnBoat> = {}): OpenTripOnBoat => ({
  tripId: "trip-1",
  number: 1042,
  hidden: false,
  regionId: "miami",
  timezone: "America/New_York",
  shared: false,
  ...WINTER,
  ...o,
});

const boat = (o: Partial<LockedBoat> = {}) =>
  ({
    id: BOAT,
    name: "Sea Ray",
    ownerAccountId: "owner-1",
    listingStatus: "APPROVED",
    locationLabel: "Miami Beach Marina",
    regionId: "miami",
    markupPercent: 15,
    cleaningFeeCents: null,
    operatingStartMinute: null,
    operatingEndMinute: null,
    advanceNoticeHours: null,
    turnaroundMinutes: 30,
    minRentalHours: null,
    insuranceExpiry: null,
    instantBook: false,
    active: true,
    capacity: 12,
    feedTokenVersion: 1,
    ...o,
  }) satisfies LockedBoat;

const inMiami = { name: "Sea Ray", timezone: "America/New_York" };
const to = (regionId: string) => ({ regionId, ...ZONES[regionId] });

/** The booking settings save, on this boat with these open trips and blocks. */
function save(
  patch: BoatBookingPatch,
  o: {
    boat?: Partial<LockedBoat>;
    trips?: OpenTripOnBoat[];
    blocks?: { startsAt: Date; endsAt: Date }[];
  } = {}
) {
  const it = boat(o.boat);
  m.now.mockResolvedValue({ regionId: it.regionId, turnaroundMinutes: it.turnaroundMinutes });
  m.lockBoat.mockImplementation(async () => {
    m.steps.push("boat");
    return it;
  });
  m.openTripsOn.mockResolvedValue(o.trips ?? []);
  m.blocksAhead.mockResolvedValue(o.blocks ?? []);
  return updateBoatBookingSettings(ctx(), { boatId: BOAT, patch });
}

beforeEach(() => {
  vi.clearAllMocks();
  m.steps.length = 0;
  m.tripBusyToRepad.mockResolvedValue([]);
  m.lockTrip.mockImplementation(async (_tx: Tx, id: string) => void m.steps.push(id));
  m.updateBoatBookingColumns.mockImplementation(
    async (_tx: Tx, _id: string, patch: BoatBookingPatch) => ({ before: {}, after: patch })
  );
});

describe("moveBlocker", () => {
  it("lets a boat go where the clock is the same, trips and blocks included", () => {
    expect(moveBlocker(inMiami, to("hamptons"), [trip()], [WINTER])).toBeNull();
    expect(moveBlocker(inMiami, to("bahamas"), [trip()], [WINTER])).toBeNull();
  });

  it("looks at each trip's own moment: Santo Domingo is New York's time in summer only", () => {
    const there = to("dominican-republic");
    expect(moveBlocker(inMiami, there, [trip(SUMMER)], [SUMMER])).toBeNull();
    expect(moveBlocker(inMiami, there, [trip(SUMMER), trip({ number: 1050 })], [])).toBe(
      "Dominican Republic is on Atlantic Standard time, so times already set on Sea Ray would change. Close these trips or put them on another boat first: KOS-1050."
    );
  });

  it("names the blocks to remove, on the boat's own clock", () => {
    const night = { startsAt: at("2027-01-11T04:30:00Z"), endsAt: at("2027-01-11T20:00:00Z") };
    expect(moveBlocker(inMiami, to("chicago"), [], [WINTER, night])).toBe(
      "Chicago is on Central time, so times already set on Sea Ray would change. Remove these blocks first, and add them again after the move: Jan 10."
    );
  });

  it("refuses while a trip has another boat too, whatever the clock", () => {
    expect(moveBlocker(inMiami, to("hamptons"), [trip({ shared: true })], [])).toBe(
      "Sea Ray is on a trip with another boat, and all of a trip's boats are in one region. Take Sea Ray off first: KOS-1042."
    );
  });

  it("leaves a trip that's already in the new region out of it", () => {
    const there = trip({ regionId: "chicago", timezone: "America/Chicago", shared: true });
    expect(moveBlocker(inMiami, to("chicago"), [there], [])).toBeNull();
  });

  it("goes by the trip's clock, not the boat's, when an older move left them apart", () => {
    const inChicago = { name: "Sea Ray", timezone: "America/Chicago" };
    expect(moveBlocker(inChicago, to("hamptons"), [trip()], [])).toBeNull();
  });

  it("says a guest is at checkout without naming a trip staff can't see", () => {
    expect(moveBlocker(inMiami, to("chicago"), [trip({ hidden: true })], [])).toBe(
      "Chicago is on Central time, so times already set on Sea Ray would change. A guest is at checkout on it now, so try again in an hour."
    );
  });

  it("keeps a boat with open trips in a region", () => {
    const none = { regionId: null, name: "A boat with no region", timezone: "America/New_York" };
    expect(moveBlocker(inMiami, none, [trip()], [])).toBe(
      "Sea Ray has open trips, so it needs a region: KOS-1042."
    );
    expect(moveBlocker(inMiami, none, [], [WINTER])).toBeNull();
  });

  it("names six trips, once each, and counts the rest", () => {
    const trips = [1, 1, 2, 3, 4, 5, 6, 7, 8].map((number) => trip({ number }));
    expect(moveBlocker(inMiami, to("chicago"), trips, [])).toContain(
      "KOS-1, KOS-2, KOS-3, KOS-4, KOS-5, KOS-6 and 2 more."
    );
  });
});

describe("insuranceOnNewClock", () => {
  const JAN_31 = at("2027-02-01T04:59:59Z"); // the end of it in New York

  it("ends on the same day there", () => {
    expect(insuranceOnNewClock(JAN_31, "America/New_York", "America/Santo_Domingo")).toEqual(
      at("2027-02-01T03:59:59Z")
    );
    expect(insuranceOnNewClock(JAN_31, "America/New_York", "Europe/Athens")).toEqual(
      at("2027-01-31T21:59:59Z")
    );
    expect(insuranceOnNewClock(JAN_31, "America/New_York", "America/Chicago")).toEqual(
      at("2027-02-01T05:59:59Z")
    );
  });

  it("is left as it is on the same clock", () => {
    const noon = at("2027-01-31T17:00:00Z");
    expect(insuranceOnNewClock(noon, "America/New_York", "America/Nassau")).toBe(noon);
  });
});

describe("a boat's new region", () => {
  it("takes its open trips along: locked first in id order, then moved and logged", async () => {
    const trips = [
      trip({ tripId: "trip-2", number: 1050 }),
      trip(),
      trip({ tripId: "trip-3", number: 1060, regionId: "hamptons" }),
    ];
    await save({ regionId: "hamptons" }, { trips });
    expect(m.steps).toEqual(["trip-1", "trip-2", "trip-3", "boat"]);
    expect(m.markFiguresStaleForBoat).toHaveBeenCalledTimes(1);
    expect(m.updateTrip.mock.calls.map(([, id, patch]) => [id, patch])).toEqual([
      ["trip-2", { regionId: "hamptons" }],
      ["trip-1", { regionId: "hamptons" }],
    ]);
    const events = m.logEvent.mock.calls.map(([, e]) => e);
    expect(events).toContainEqual(
      expect.objectContaining({
        tripId: "trip-1",
        type: "trip.details_changed",
        summary: "Region changed to The Hamptons, with Sea Ray",
        before: { regionId: "miami" },
        after: { regionId: "hamptons" },
      })
    );
    expect(events.at(-1)).toMatchObject({
      type: "boat.settings_changed",
      summary: "Booking settings changed on Sea Ray: region",
      data: { movedTripIds: ["trip-2", "trip-1"] },
    });
  });

  it("is refused on the region field, and nothing is written, when a time would change", async () => {
    const refused = save({ regionId: "chicago" }, { trips: [trip()] });
    await expect(refused).rejects.toBeInstanceOf(InvalidFields);
    await expect(refused).rejects.toMatchObject({
      fieldErrors: { regionId: [expect.stringContaining("KOS-1042")] },
    });
    expect(m.updateBoatBookingColumns).not.toHaveBeenCalled();
    expect(m.updateTrip).not.toHaveBeenCalled();
    expect(m.logEvent).not.toHaveBeenCalled();
  });

  it("is refused when a trip turned up after the locks, or went before them", async () => {
    m.lockTrip.mockRejectedValue(new AccessDenied("That trip doesn't exist.", 404));
    await expect(save({ regionId: "hamptons" }, { trips: [trip()] })).rejects.toBeInstanceOf(
      ConflictError
    );
    expect(m.updateTrip).not.toHaveBeenCalled();
  });

  it("keeps the insurance's day, and says only the region changed", async () => {
    const insuranceExpiry = at("2027-02-01T04:59:59Z");
    await save({ regionId: "dominican-republic" }, { boat: { insuranceExpiry } });
    expect(m.updateBoatBookingColumns).toHaveBeenCalledWith(expect.anything(), BOAT, {
      regionId: "dominican-republic",
      insuranceExpiry: at("2027-02-01T03:59:59Z"),
    });
    expect(m.logEvent.mock.calls.at(-1)?.[1].summary).toBe(
      "Booking settings changed on Sea Ray: region"
    );
  });

  it("takes a new insurance date saved with it as it comes", async () => {
    const insuranceExpiry = at("2028-01-01T03:59:59Z");
    await save(
      { regionId: "dominican-republic", insuranceExpiry },
      { boat: { insuranceExpiry: at("2027-02-01T04:59:59Z") } }
    );
    expect(m.updateBoatBookingColumns.mock.calls[0][2].insuranceExpiry).toBe(insuranceExpiry);
  });

  it("checks nothing when the region is the one it has", async () => {
    await save({ regionId: "miami" }, { trips: [trip({ shared: true })] });
    expect(m.steps).toEqual(["boat"]);
    expect(m.assertRegionTakesNew).not.toHaveBeenCalled();
    expect(m.updateTrip).not.toHaveBeenCalled();
  });

  it("asks the region guard about a region it moves into, not about one it leaves", async () => {
    await save({ regionId: "chicago" });
    expect(m.assertRegionTakesNew).toHaveBeenCalledWith(
      expect.anything(),
      "chicago",
      "boats",
      "staff"
    );
    m.assertRegionTakesNew.mockClear();
    await save({ regionId: null }, { boat: { active: false } });
    expect(m.assertRegionTakesNew).not.toHaveBeenCalled();
  });
});

describe("turning a boat on", () => {
  it("needs somewhere it leaves from", async () => {
    for (const locationLabel of [null, "  ", "N/A"]) {
      await expect(
        save({ active: true }, { boat: { active: false, locationLabel } })
      ).rejects.toMatchObject({
        fieldErrors: { locationLabel: ["Set where the boat leaves from before it goes live."] },
      });
    }
    expect(m.updateBoatBookingColumns).not.toHaveBeenCalled();
    await save({ active: true }, { boat: { active: false } });
    expect(m.updateBoatBookingColumns).toHaveBeenCalledTimes(1);
  });

  it("doesn't hold back the other settings of one already live without it", async () => {
    await save({ instantBook: true }, { boat: { locationLabel: null } });
    await save({ active: true }, { boat: { locationLabel: null } });
    expect(m.updateBoatBookingColumns).toHaveBeenCalledTimes(2);
  });
});
