import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/shared/lib/use-case";

const m = vi.hoisted(() => ({
  findCaptainClashes: vi.fn(),
  getCaptainFacts: vi.fn(),
  getTripBoats: vi.fn(),
  lockCaptain: vi.fn(),
  getUserName: vi.fn(),
}));

vi.mock("../queries/trip-boats.reads", () => ({
  findCaptainClashes: m.findCaptainClashes,
  getCaptainFacts: m.getCaptainFacts,
  getTripBoats: m.getTripBoats,
}));
vi.mock("../queries/trip-boats.writes", () => ({ lockCaptain: m.lockCaptain }));
vi.mock("../queries/trips.reads", () => ({ getUserName: m.getUserName }));

const { captainClashesOnTrip, captainViolations, lockCaptains } = await import("./captain-checks");

const TZ = "America/New_York";
const ctx: Ctx = {
  tx: {} as Ctx["tx"],
  actor: { kind: "STAFF", userId: "broker-1", roles: ["broker"] },
  now: new Date("2026-10-22T15:00:00Z"),
  after: () => {},
};
// Dec 10, 6 pm to Dec 11, 2 am in Miami (UTC-5): a charter over midnight.
const slot = {
  tripBoatId: "tb1",
  startsAt: new Date("2026-12-10T23:00:00Z"),
  endsAt: new Date("2026-12-11T07:00:00Z"),
  guestCount: 8,
};
const captain = (
  o: Partial<{
    status: string;
    licenseExpiry: Date | null;
    maxPassengers: number | null;
    roles: string[];
    banned: boolean;
  }>
) => ({
  status: "ACTIVE",
  licenseExpiry: new Date("2027-01-01T05:00:00Z"),
  maxPassengers: null,
  defaultTripCostCents: null,
  roles: ["captain"],
  banned: false,
  ...o,
});
const codes = (v: { code: string; hard: boolean }[]) => v.map((x) => [x.code, x.hard]);

beforeEach(() => {
  vi.clearAllMocks();
  m.getUserName.mockResolvedValue("Sam");
  m.findCaptainClashes.mockResolvedValue([]);
});

describe("captainViolations", () => {
  it("passes an active, licensed, free captain", async () => {
    m.getCaptainFacts.mockResolvedValue(captain({}));
    expect(await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "all" })).toEqual(
      []
    );
    expect(m.findCaptainClashes).toHaveBeenCalledWith(
      ctx.tx,
      "cap-1",
      slot.startsAt,
      slot.endsAt,
      "tb1"
    );
  });

  it("refuses a license with no expiry on file, or one that runs out mid-trip", async () => {
    m.getCaptainFacts.mockResolvedValue(captain({ licenseExpiry: null }));
    expect(
      codes(await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "all" }))
    ).toEqual([["LICENSE_UNKNOWN", true]]);
    // Expires Dec 10 local: valid on the start day, not on the day the trip ends.
    m.getCaptainFacts.mockResolvedValue(
      captain({ licenseExpiry: new Date("2026-12-10T16:00:00Z") })
    );
    expect(
      codes(await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "all" }))
    ).toEqual([["LICENSE_EXPIRED", true]]);
    // A trip ending at midnight ends on the day before.
    const toMidnight = { ...slot, endsAt: new Date("2026-12-11T05:00:00Z") };
    expect(
      await captainViolations(ctx, "cap-1", toMidnight, { timezone: TZ, checks: "all" })
    ).toEqual([]);
  });

  it("refuses an inactive or busy captain, and warns on max passengers", async () => {
    m.getCaptainFacts.mockResolvedValue(captain({ status: "INACTIVE", maxPassengers: 6 }));
    m.findCaptainClashes.mockResolvedValue([{ tripBoatId: "tb9", tripId: "t9", number: 1042 }]);
    const v = await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "all" });
    expect(codes(v)).toEqual([
      ["CAPTAIN_INACTIVE", true],
      ["CAPTAIN_BUSY", true],
      ["CAPTAIN_MAX_PASSENGERS", false],
    ]);
    expect(v[1].message).toMatch(/^Sam is on KOS-1042/);
  });

  it("checks only max passengers for a new guest count", async () => {
    m.getCaptainFacts.mockResolvedValue(
      captain({ status: "INACTIVE", licenseExpiry: null, maxPassengers: 6 })
    );
    expect(
      codes(await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "guests" }))
    ).toEqual([["CAPTAIN_MAX_PASSENGERS", false]]);
    expect(m.findCaptainClashes).not.toHaveBeenCalled();
  });

  it("refuses a login without the captain role, or a deactivated one, and says only that", async () => {
    // A customer id sent straight to the server: the rest would fail too, but the role is the answer.
    m.getCaptainFacts.mockResolvedValue(
      captain({ roles: ["customer"], status: "INACTIVE", licenseExpiry: null })
    );
    m.findCaptainClashes.mockResolvedValue([{ tripBoatId: "tb9", tripId: "t9", number: 1042 }]);
    let v = await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "all" });
    expect(v).toEqual([
      { code: "NOT_A_CAPTAIN", message: "Sam doesn't have the captain role.", hard: true },
    ]);
    m.getCaptainFacts.mockResolvedValue(captain({ roles: ["broker", "captain"], banned: true }));
    v = await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "all" });
    expect(v).toEqual([
      { code: "CAPTAIN_DEACTIVATED", message: "Sam is deactivated.", hard: true },
    ]);
    expect(m.findCaptainClashes).not.toHaveBeenCalled();
  });

  it("leaves the login alone for a new guest count", async () => {
    m.getCaptainFacts.mockResolvedValue(captain({ banned: true, maxPassengers: 6 }));
    expect(
      codes(await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "guests" }))
    ).toEqual([["CAPTAIN_MAX_PASSENGERS", false]]);
  });

  it("refuses someone with no captain profile", async () => {
    m.getCaptainFacts.mockResolvedValue(null);
    expect(
      codes(await captainViolations(ctx, "cap-1", slot, { timezone: TZ, checks: "guests" }))
    ).toEqual([["NOT_A_CAPTAIN", true]]);
  });
});

describe("lockCaptains", () => {
  it("locks each captain once, in id order", async () => {
    await lockCaptains(ctx, ["cap-b", null, "cap-a", "cap-b"]);
    expect(m.lockCaptain.mock.calls.map((c) => c[1])).toEqual(["cap-a", "cap-b"]);
  });
});

describe("captainClashesOnTrip", () => {
  const boat = (id: string, captainUserId: string | null) => ({
    id,
    boatName: `Boat ${id}`,
    captainUserId,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
  });

  it("locks the trip's captains, then lists the ones on another trip at the time", async () => {
    m.getTripBoats.mockResolvedValue([
      boat("tb2", "cap-b"),
      boat("tb1", "cap-a"),
      boat("tb3", null),
    ]);
    m.findCaptainClashes.mockImplementation(async (_q: unknown, userId: string) =>
      userId === "cap-b" ? [{ tripBoatId: "tb9", tripId: "t9", number: 1042 }] : []
    );
    const clashes = await captainClashesOnTrip(ctx, "trip-1");
    expect(m.lockCaptain.mock.calls.map((c) => c[1])).toEqual(["cap-a", "cap-b"]);
    expect(clashes.map((c) => [c.tripBoatId, c.captainUserId, c.violation.code])).toEqual([
      ["tb2", "cap-b", "CAPTAIN_BUSY"],
    ]);
    expect(clashes[0].violation.message).toBe(
      "Boat tb2's captain, Sam, is on KOS-1042 at that time."
    );
  });

  it("takes no locks for a trip with no captains", async () => {
    m.getTripBoats.mockResolvedValue([boat("tb1", null)]);
    expect(await captainClashesOnTrip(ctx, "trip-1")).toEqual([]);
    expect(m.lockCaptain).not.toHaveBeenCalled();
  });
});
