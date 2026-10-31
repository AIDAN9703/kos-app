import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BoatCard } from "@/features/boats/boat.types";
import { InvalidFields } from "@/shared/lib/errors";

const m = vi.hoisted(() => ({
  serviceFeeBps: vi.fn(),
  searchActiveCards: vi.fn(),
  listRegions: vi.fn(),
}));
vi.mock("@/database/client", () => ({ db: {} }));
vi.mock("@/features/boats/boat.service", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/boats/boat.service")>()),
  boatService: { serviceFeeBps: m.serviceFeeBps, searchActiveCards: m.searchActiveCards },
}));
vi.mock("@/features/settings/queries/regions.reads", () => ({ listRegions: m.listRegions }));

const { listLiveBoats } = await import("./search.data");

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

beforeEach(() => {
  vi.resetAllMocks();
  m.serviceFeeBps.mockResolvedValue(1_299);
  m.searchActiveCards.mockResolvedValue({ cards: [CARD], totalCount: 21 });
  m.listRegions.mockResolvedValue([
    {
      id: "miami",
      name: "Miami",
      timezone: "America/New_York",
      isActive: true,
      boatCount: 160,
      liveBoatCount: 156,
    },
    {
      id: "greece",
      name: "Greece",
      timezone: "Europe/Athens",
      isActive: true,
      boatCount: 2,
      liveBoatCount: 0,
    },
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
      regions: [{ id: "miami", name: "Miami", boatCount: 156 }],
    });
  });

  it("refuses a bad filter before reading anything", async () => {
    await expect(listLiveBoats({ region: "narnia" })).rejects.toBeInstanceOf(InvalidFields);
    expect(m.searchActiveCards).not.toHaveBeenCalled();
    expect(m.listRegions).not.toHaveBeenCalled();
  });
});
