import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ boats: vi.fn(), regions: vi.fn(), cached: vi.fn() }));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/boats/boat.data", () => ({ PUBLIC_BOATS_TAG: "public-boats" }));
vi.mock("@/features/settings/regions.data", () => ({ REGIONS_CACHE_TAG: "regions" }));
vi.mock("@/features/search/queries/places.reads", () => ({ listLiveBoatSpots: m.boats }));
vi.mock("@/features/settings/queries/regions.reads", () => ({ listRegionChoices: m.regions }));
vi.mock("@/shared/lib/utils/general-utils", () => ({ cachedFetch: m.cached }));

const { getPlaces } = await import("./places.data");

beforeEach(() => {
  vi.resetAllMocks();
  m.cached.mockImplementation((_key: string, read: () => unknown) => read());
  m.boats.mockResolvedValue([{ regionId: "hamptons", lat: null, lng: null, photo: "a.jpg" }]);
  m.regions.mockResolvedValue([{ id: "hamptons", name: "Hamptons", isActive: true }]);
});

describe("getPlaces", () => {
  it("is the places with live boats, read again when a boat or a region changes", async () => {
    expect(await getPlaces()).toEqual([
      { label: "Hamptons", href: "/boats/search?region=hamptons", photo: "a.jpg" },
    ]);
    expect(m.cached.mock.lastCall![2]).toEqual({ tags: ["public-boats", "regions"] });
  });

  it("offers none when the read fails, instead of failing the page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.boats.mockRejectedValue(new Error("no database"));
    expect(await getPlaces()).toEqual([]);
  });
});
