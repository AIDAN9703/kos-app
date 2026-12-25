import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoatCard } from "@/features/boats/boat.types";
import type { RegionRow } from "@/features/settings/settings.types";
import { InvalidFields } from "@/shared/lib/errors";

const m = vi.hoisted(() => ({
  serviceFeeBps: vi.fn(),
  searchActiveCards: vi.fn(),
  listRegions: vi.fn(),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/boats/boat.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/boats/boat.service")>()),
  boatService: {
    serviceFeeBps: m.serviceFeeBps,
    searchActiveCards: m.searchActiveCards,
    getMapPins: async () => [],
  },
}));
vi.mock("@/features/settings/queries/regions.reads", () => ({ listRegions: m.listRegions }));

const { listLiveBoats, searchBoats } = await import("./search.data");

const dialect = new PgDialect();
const render = (q: SQL | undefined) => (q ? dialect.sqlToQuery(q) : { sql: "", params: [] });

const CARD: BoatCard = {
  id: "5d2a3c1e-7b9f-4e6a-8c1d-2f3e4a5b6c7d",
  name: "Lady Grey",
  displayTitle: null,
  mainImage: "https://img/main.jpg",
  galleryImages: null,
  locationLabel: "Miami Beach Marina",
  capacity: 12,
  lengthFt: 52,
  instantBook: false,
  regionId: "miami",
  fromCents: 150_000,
  startingHourlyRate: 375,
};

const region = (patch: Partial<RegionRow>): RegionRow => ({
  id: "miami",
  name: "Miami",
  timezone: "America/New_York",
  isActive: true,
  seasonFrom: null,
  seasonTo: null,
  boatCount: 160,
  liveBoatCount: 156,
  tripCount: 0,
  ...patch,
});

beforeEach(() => {
  vi.resetAllMocks();
  m.serviceFeeBps.mockResolvedValue(1_299);
  m.searchActiveCards.mockResolvedValue({ cards: [CARD], totalCount: 21 });
  m.listRegions.mockResolvedValue([
    region({ id: "miami", name: "Miami", liveBoatCount: 156 }),
    region({ id: "greece", name: "Greece", liveBoatCount: 0 }),
    region({ id: "the-hamptons", name: "The Hamptons", liveBoatCount: 8 }),
  ]);
});

describe("listLiveBoats", () => {
  it("filters live boats by region and party size", async () => {
    await listLiveBoats({ region: "miami", guests: "8" });
    const { where } = m.searchActiveCards.mock.calls[0][0];
    const { sql, params } = render(where);
    expect(sql).toContain('"boat"."active" = $');
    expect(sql).toContain('"boat"."region_id" = $');
    expect(sql).toContain('"boat"."capacity" >= $');
    expect(params).toEqual(expect.arrayContaining([true, "miami", 8]));
  });

  it("asks for one page, featured boats first", async () => {
    await listLiveBoats({ page: "3", pageSize: "10" });
    const { where, orderBy, limit, offset } = m.searchActiveCards.mock.calls[0][0];
    expect({ limit, offset }).toEqual({ limit: 10, offset: 20 });
    expect(render(where).sql).not.toContain("region_id");
    expect(render(orderBy[0]).sql).toContain('"boat"."featured" desc');
  });

  it("returns the API page, with only the regions that have live boats", async () => {
    expect(await listLiveBoats({})).toEqual({
      boats: [
        {
          id: CARD.id,
          name: "Lady Grey",
          title: null,
          photo: "https://img/main.jpg",
          region: { id: "miami", name: "Miami" },
          location: "Miami Beach Marina",
          guests: 12,
          lengthFt: 52,
          instantBook: false,
          fromCents: 150_000,
        },
      ],
      page: 1,
      pageSize: 20,
      total: 21,
      totalPages: 2,
      regions: [
        { id: "miami", name: "Miami", boatCount: 156 },
        { id: "the-hamptons", name: "The Hamptons", boatCount: 8 },
      ],
    });
  });

  it("takes every region it offers, and refuses any other by naming them", async () => {
    const { regions } = await listLiveBoats({});
    for (const { id } of regions) await listLiveBoats({ region: id });
    m.searchActiveCards.mockClear();

    // Not a region, one with no live boats, and text that couldn't be a region.
    for (const id of ["narnia", "greece", "Miami Beach!"]) {
      const refusal = await listLiveBoats({ region: id }).catch((error) => error);
      expect(refusal).toBeInstanceOf(InvalidFields);
      expect(refusal.fieldErrors).toEqual({ region: ["Pick a region: miami, the-hamptons."] });
    }
    expect(m.searchActiveCards).not.toHaveBeenCalled();
  });

  it("refuses another bad filter before reading anything", async () => {
    await expect(listLiveBoats({ guests: "abc" })).rejects.toBeInstanceOf(InvalidFields);
    expect(m.searchActiveCards).not.toHaveBeenCalled();
    expect(m.listRegions).not.toHaveBeenCalled();
  });
});

describe("searchBoats", () => {
  const regionSearched = async (region?: string) => {
    await searchBoats({ searchParams: { region } });
    return render(m.searchActiveCards.mock.lastCall![0].where);
  };

  it("finds a region's boats, and none for a region that isn't there", async () => {
    for (const id of ["the-hamptons", "narnia"]) {
      const { sql, params } = await regionSearched(id);
      expect(sql).toContain('"boat"."region_id" = $');
      expect(params).toContain(id);
    }
  });

  it("filters nothing for text that can't be a region", async () => {
    for (const text of [undefined, "", "Miami Beach!"])
      expect((await regionSearched(text)).sql).not.toContain("region_id");
  });
});
