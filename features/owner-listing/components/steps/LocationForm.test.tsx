import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { RegionChoice } from "@/features/settings/settings.types";
import type { ListingDraft } from "../../listing.types";

vi.mock("next/navigation", () => ({
  useRouter: () => ({}),
  useSelectedLayoutSegment: () => "location",
}));
vi.mock("../../listing.actions", () => ({ saveListingStepAction: vi.fn() }));

const { LocationForm } = await import("./LocationForm");

const region = (id: string, name: string, timezone: string, isActive = true): RegionChoice => ({
  id,
  name,
  timezone,
  isActive,
  seasonFrom: null,
  seasonTo: null,
});
const REGIONS = [
  region("miami", "Miami", "America/New_York"),
  region("chicago", "Chicago", "America/Chicago"),
  region("hamptons", "The Hamptons", "America/New_York"),
  region("bahamas", "Bahamas", "America/Nassau", false),
  region("a-region-added-later", "A region added later", "America/Santo_Domingo"),
];

function form(over: Partial<ListingDraft> = {}): string {
  const draft = {
    id: "b1",
    status: "DRAFT",
    locationLabel: null,
    locationCoordinates: null,
    dockInfo: null,
    parkingInfo: null,
    regionId: null,
    regionName: null,
    ...over,
  } as ListingDraft;
  return renderToStaticMarkup(<LocationForm draft={draft} advance regions={REGIONS} />);
}
const chosen = (html: string) => /<option[^>]*selected=""[^>]*>([^<]*)/.exec(html)?.[1];

describe("the location step's Region", () => {
  it("offers every active region by its own name and clock, and Another location", () => {
    const html = form();
    expect(html).toContain("Miami (Eastern time)");
    expect(html).toContain("The Hamptons (Eastern time)");
    expect(html).toContain("A region added later (Atlantic Standard time)");
    expect(html).toContain(">Another location</option>");
    expect(html).not.toContain("Bahamas");
  });

  it("picks none for the owner", () => {
    expect(chosen(form())).toBe("Choose the region");
  });

  it("shows what was saved: a region, one since switched off, or another location", () => {
    const place = { locationLabel: "Marina Uno" };
    expect(chosen(form({ ...place, regionId: "hamptons" }))).toBe("The Hamptons (Eastern time)");
    expect(chosen(form({ ...place, regionId: "bahamas" }))).toBe("Bahamas (Eastern time)");
    const elsewhere = form(place);
    expect(chosen(elsewhere)).toBe("Another location");
    expect(elsewhere).toContain("The team will be in touch.");
  });
});

describe("the location step's marina", () => {
  it("starts from the saved place, and says whether it's on the map", () => {
    const typed = form({ locationLabel: "Marina Uno" });
    expect(typed).toContain('value="Marina Uno"');
    expect(typed).toContain("Pick it from the suggestions to put it on the map.");
    const picked = form({
      locationLabel: "Marina Uno",
      locationCoordinates: { lat: 25.78, lng: -80.14 },
    });
    expect(picked).toContain("with its place on the map.");
  });
});
