import { describe, expect, it } from "vitest";
import { placeLabel, placeWarning } from "./boat-place";

const REGIONS = [
  { id: "miami", name: "Miami" },
  { id: "chicago", name: "Chicago" },
  { id: "nice", name: "Nice" },
  { id: "dominican-republic", name: "Dominican Republic" },
];
const MIAMI = { lat: 25.77, lng: -80.14 };
const PUNTA_CANA = { lat: 18.5, lng: -68.37 };
const MIAMI_BOATS = [MIAMI, { lat: 25.9, lng: -80.12 }, { lat: 26.1, lng: -80.11 }];

const boat = (patch: Partial<Parameters<typeof placeWarning>[0]> = {}) => ({
  locationLabel: "Miami Beach Marina",
  regionId: "miami",
  point: MIAMI,
  ...patch,
});

describe("placeLabel", () => {
  it("is the label, trimmed", () => {
    expect(placeLabel(" Miami Beach Marina ")).toBe("Miami Beach Marina");
    expect(placeLabel("Naples")).toBe("Naples");
  });

  it("is nothing when the label only says there is none", () => {
    for (const none of [null, undefined, "", "  ", "N/A", "n/a", " NA "])
      expect(placeLabel(none)).toBeNull();
  });
});

describe("placeWarning", () => {
  it("says nothing when the label, the point and the region agree", () => {
    expect(placeWarning(boat(), REGIONS, MIAMI_BOATS)).toBeNull();
    expect(placeWarning(boat({ locationLabel: null, point: null }), REGIONS, [])).toBeNull();
  });

  it("says when the label names another region", () => {
    expect(
      placeWarning(boat({ locationLabel: "Cap Cana, Dominican Republic" }), REGIONS, MIAMI_BOATS)
    ).toBe("The location says Dominican Republic, but the region is Miami.");
  });

  it("only takes whole names, and not beside the boat's own region", () => {
    expect(placeWarning(boat({ locationLabel: "Venice Marina" }), REGIONS, [])).toBeNull();
    expect(placeWarning(boat({ locationLabel: "Chicago Ave, Miami" }), REGIONS, [])).toBeNull();
  });

  it("says when the map point is far from the region's other boats", () => {
    expect(placeWarning(boat({ point: PUNTA_CANA }), REGIONS, MIAMI_BOATS)).toMatch(
      /^The map point is about \d{3} miles from the other boats in Miami\.$/
    );
    // One misplaced boat doesn't make the right ones look wrong.
    expect(placeWarning(boat(), REGIONS, [...MIAMI_BOATS, PUNTA_CANA])).toBeNull();
  });

  it("has nothing to compare for the first boat in a region, or one with no region", () => {
    expect(placeWarning(boat({ point: PUNTA_CANA }), REGIONS, [])).toBeNull();
    expect(placeWarning(boat({ regionId: null }), REGIONS, MIAMI_BOATS)).toBeNull();
  });
});
