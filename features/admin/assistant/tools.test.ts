import { beforeEach, describe, expect, it, vi } from "vitest";
import { listInquiries } from "@/features/inquiries/inquiries.data";
import { getPipeline } from "@/features/pipeline/pipeline.data";
import { getTrailingMonths } from "@/features/reports/dashboard.data";
import type { RegionChoice } from "@/features/settings/settings.types";
import { assistantToolsFor } from "./tools";

/** The desk tools go by the regions in the table: any name staff gave one, never a fixed list. */

const region = (id: string, name: string, isActive = true): RegionChoice => ({
  id,
  name,
  timezone: "America/New_York",
  isActive,
  seasonFrom: null,
  seasonTo: null,
});

vi.mock("@/features/settings/regions.data", () => ({
  getRegionChoices: async () => [
    region("miami", "Miami"),
    region("dominican-republic", "Dominican Republic"),
    region("greece", "Greece", false),
  ],
}));
vi.mock("@/features/pipeline/pipeline.data", () => ({ getPipeline: vi.fn() }));
vi.mock("@/features/inquiries/inquiries.data", () => ({ listInquiries: vi.fn() }));
vi.mock("@/features/reports/dashboard.data", () => ({
  getTrailingMonths: vi.fn(),
  getFleetLeaders: vi.fn(),
  getUpcomingTrips: vi.fn(),
}));
vi.mock("@/features/reports/needs-you.data", () => ({ getNeedsYou: vi.fn() }));
vi.mock("@/features/trips/trip.data", () => ({ getTripPage: vi.fn() }));
vi.mock("./marketing-tools", () => ({ marketingTools: {} }));

const CALL = { toolCallId: "c", messages: [], context: {} } as never;
const tools = assistantToolsFor(false);
const search = (asked?: string) => tools.search_trips.execute!({ region: asked, limit: 15 }, CALL);
const months = (asked?: string) =>
  tools.monthly_summary.execute!({ region: asked, months: 6 }, CALL);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getPipeline).mockResolvedValue({
    lane: "all",
    total: 0,
    counts: {},
    rows: [],
  } as never);
  vi.mocked(getTrailingMonths).mockResolvedValue([]);
});

describe("a region the agent asks for", () => {
  it("is found by its name or its id, on or off", async () => {
    for (const asked of ["Dominican Republic", " dominican republic ", "dominican-republic"]) {
      await search(asked);
      expect(vi.mocked(getPipeline).mock.lastCall?.[0]).toMatchObject({
        region: "dominican-republic",
      });
    }
    expect(await months("greece")).toMatchObject({ region: "Greece" });
    expect(getTrailingMonths).toHaveBeenCalledExactlyOnceWith({ months: 6, regionId: "greece" });
  });

  it("is every region when it names none", async () => {
    await search();
    expect(vi.mocked(getPipeline).mock.lastCall?.[0]).toMatchObject({ region: undefined });
    expect(await months()).toMatchObject({ region: "all" });
    expect(getTrailingMonths).toHaveBeenCalledExactlyOnceWith({ months: 6, regionId: undefined });
  });

  it("is answered with the ones there are when there's none by that name", async () => {
    const error = 'No region "Atlantis". The regions are Miami, Dominican Republic, Greece.';
    expect(await search("Atlantis")).toEqual({ error });
    expect(await months("Atlantis")).toEqual({ error });
    expect(getPipeline).not.toHaveBeenCalled();
    expect(getTrailingMonths).not.toHaveBeenCalled();
  });
});

describe("search_inquiries", () => {
  it("names a lead's region, and says when it has none", async () => {
    const at = new Date("2026-12-24T17:00:00Z");
    const lead = (regionId: string | null) => ({
      id: "i1",
      source: "WEBSITE",
      regionId,
      createdAt: at,
      replyDueAt: at,
      firstRepliedAt: null,
    });
    vi.mocked(listInquiries).mockResolvedValue({
      total: 2,
      rows: [lead("dominican-republic"), lead(null)],
    } as never);
    expect(await tools.search_inquiries.execute!({ limit: 15 }, CALL)).toMatchObject({
      inquiries: [
        { region: "Dominican Republic", received: "Thu Dec 24, 2026 · 12:00 PM EST" },
        { region: null },
      ],
    });
  });
});
