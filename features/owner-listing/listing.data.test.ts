import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidFields } from "@/shared/lib/errors";

/** What the location and documents steps save: the point with the label, the region, the insurance's last day. */
const m = vi.hoisted(() => ({
  getDraft: vi.fn(),
  updateDraft: vi.fn(),
  assertRegionTakesNew: vi.fn(),
  setListingLive: vi.fn(),
  blocksAhead: vi.fn(),
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/features/app-settings/queries/policy.reads", () => ({ getPolicy: vi.fn() }));
vi.mock("@/features/boat-catalog/boat-catalog.service", () => ({ resolveMakeAndModel: vi.fn() }));
vi.mock("@/features/owner-accounts/owner-accounts.service", () => ({ ensureAccountFor: vi.fn() }));
vi.mock("@/features/settings/use-cases", () => ({ assertRegionTakesNew: m.assertRegionTakesNew }));
vi.mock("@/features/settings/queries/regions.reads", () => ({
  getRegionTimezone: async (_q: unknown, id: string) =>
    ({ miami: "America/New_York", greece: "Europe/Athens" })[id] ?? null,
  getRegionStates: async () => new Map([["greece", { name: "Greece", isActive: true }]]),
}));
vi.mock("@/features/boats/queries/boat-busy.reads", () => ({
  blocksAhead: m.blocksAhead,
  openTripsOn: vi.fn(),
}));
vi.mock("@/features/trips/queries/trips.writes", () => ({ updateTrip: vi.fn() }));
vi.mock("@/features/history/log", () => ({ logEvent: vi.fn() }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: vi.fn() }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({
  assertSignedIn: async () => ({ id: "user-1", roles: [] }),
  can: () => false,
}));
vi.mock("./listing.service", () => ({
  getDraft: m.getDraft,
  updateDraft: m.updateDraft,
  setListingLive: m.setListingLive,
}));
vi.mock("./use-cases", () => ({}));

const { saveListingStep, setMyListingLive } = await import("./listing.data");

const BOAT = "5b0f3a2e-8f9c-4d1a-9a57-000000000001";
const POINT = { lat: 25.78, lng: -80.14 };
const draft = {
  name: "Sea Ray 55",
  locationLabel: "Marina Uno, Springfield" as string | null,
  status: "DRAFT",
  regionId: null as string | null,
  timezone: "America/New_York",
  insuranceExpiry: null as Date | null,
};
const place = {
  locationLabel: "Marina Uno, Springfield",
  locationCoordinates: POINT,
  dockInfo: "",
  parkingInfo: "",
};
const saved = () => m.updateDraft.mock.calls[0][2];

beforeEach(() => {
  vi.resetAllMocks();
  m.getDraft.mockResolvedValue(draft);
  m.blocksAhead.mockResolvedValue([]);
});

describe("saving the location step", () => {
  it("saves the place, its point and the region, checked first", async () => {
    await saveListingStep(BOAT, "location", { ...place, regionId: "miami" });
    expect(m.assertRegionTakesNew).toHaveBeenCalledWith({ name: "db" }, "miami", "boats", "public");
    expect(saved()).toEqual({
      locationLabel: "Marina Uno, Springfield",
      locationCoordinates: POINT,
      dockInfo: null,
      parkingInfo: null,
      regionId: "miami",
      insuranceExpiry: null,
    });
  });

  it("saves another location as no region, and a typed place without a point", async () => {
    m.getDraft.mockResolvedValue({ ...draft, regionId: "miami" });
    await saveListingStep(BOAT, "location", {
      ...place,
      locationCoordinates: null,
      regionId: null,
    });
    expect(saved()).toMatchObject({ regionId: null, locationCoordinates: null });
  });

  it("saves nothing without an answer for the region", async () => {
    await expect(
      saveListingStep(BOAT, "location", { ...place, regionId: "" })
    ).rejects.toBeInstanceOf(InvalidFields);
    expect(m.updateDraft).not.toHaveBeenCalled();
  });

  it("keeps the insurance's last day when the region changes the clock", async () => {
    m.getDraft.mockResolvedValue({
      ...draft,
      regionId: "miami",
      // The end of Mar 31 in Miami.
      insuranceExpiry: new Date("2027-04-01T03:59:59Z"),
    });
    await saveListingStep(BOAT, "location", { ...place, regionId: "greece" });
    // The end of Mar 31 in Athens.
    expect(saved().insuranceExpiry).toEqual(new Date("2027-03-31T20:59:59Z"));
  });

  it("refuses another clock while days are blocked on it: they'd move to other hours", async () => {
    m.getDraft.mockResolvedValue({ ...draft, regionId: "miami" });
    m.blocksAhead.mockResolvedValue([
      { startsAt: new Date("2027-07-04T04:00:00Z"), endsAt: new Date("2027-07-05T04:00:00Z") },
    ]);
    await expect(
      saveListingStep(BOAT, "location", { ...place, regionId: "greece" })
    ).rejects.toMatchObject({
      fieldErrors: { regionId: [expect.stringContaining("Remove these blocks first")] },
    });
    expect(m.updateDraft).not.toHaveBeenCalled();
  });

  it("leaves the region to the team once KOS has turned the listing on", async () => {
    m.getDraft.mockResolvedValue({ ...draft, status: "APPROVED", regionId: "miami" });
    await saveListingStep(BOAT, "location", { ...place, regionId: "greece" });
    expect(m.assertRegionTakesNew).not.toHaveBeenCalled();
    expect(saved()).not.toHaveProperty("regionId");
  });
});

describe("saving the documents step", () => {
  it("covers the insurance to the end of its last day on the boat's clock", async () => {
    await saveListingStep(BOAT, "documents", { insuranceExpiry: "2027-03-31" });
    expect(saved().insuranceExpiry).toEqual(new Date("2027-04-01T03:59:59Z"));

    m.updateDraft.mockClear();
    m.getDraft.mockResolvedValue({ ...draft, timezone: "America/Chicago" });
    await saveListingStep(BOAT, "documents", { insuranceExpiry: "2027-03-31" });
    expect(saved().insuranceExpiry).toEqual(new Date("2027-04-01T04:59:59Z"));
  });

  it("clears a blank date and keeps one that's left out", async () => {
    await saveListingStep(BOAT, "documents", { insuranceExpiry: "" });
    expect(saved().insuranceExpiry).toBeNull();

    m.updateDraft.mockClear();
    await saveListingStep(BOAT, "documents", { hullId: "ABC12345D919" });
    expect(saved().insuranceExpiry).toBeUndefined();
  });
});

describe("showing a listing again", () => {
  const approved = { ...draft, status: "APPROVED", regionId: "miami" };

  it("checks its region and its place first, as when staff turn it on", async () => {
    m.getDraft.mockResolvedValue(approved);
    await setMyListingLive(BOAT, true);
    expect(m.assertRegionTakesNew).toHaveBeenCalledWith({ name: "db" }, "miami", "boats", "public");
    expect(m.setListingLive).toHaveBeenCalledWith("user-1", BOAT, true);

    m.setListingLive.mockClear();
    m.assertRegionTakesNew.mockRejectedValueOnce(new Error("KOS isn't taking new boats there"));
    await expect(setMyListingLive(BOAT, true)).rejects.toThrow("isn't taking new boats");
    m.getDraft.mockResolvedValue({ ...approved, locationLabel: "N/A" });
    await expect(setMyListingLive(BOAT, true)).rejects.toThrow("Set where the boat leaves from");
    expect(m.setListingLive).not.toHaveBeenCalled();
  });

  it("hides one with no questions asked", async () => {
    await setMyListingLive(BOAT, false);
    expect(m.assertRegionTakesNew).not.toHaveBeenCalled();
    expect(m.setListingLive).toHaveBeenCalledWith("user-1", BOAT, false);
  });
});
