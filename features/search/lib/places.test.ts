import { describe, expect, it } from "vitest";
import { placesWithBoats, TOWN_LINKS, type LiveBoatSpot } from "./places";

const REGIONS = [
  { id: "miami", name: "Miami", isActive: true },
  { id: "connecticut", name: "Connecticut", isActive: true },
  { id: "hamptons", name: "Hamptons", isActive: true },
  { id: "bahamas", name: "Bahamas", isActive: false },
];

const boat = (patch: Partial<LiveBoatSpot> = {}): LiveBoatSpot => ({
  regionId: "miami",
  lat: 25.77,
  lng: -80.14,
  photo: null,
  ...patch,
});
const NAPLES = { lat: 26.13, lng: -81.79 };
const SAG_HARBOR = { lat: 41.0, lng: -72.29 };

const labels = (boats: LiveBoatSpot[]) => placesWithBoats(boats, REGIONS).map((p) => p.label);
const query = (href: string) => Object.fromEntries(new URL(href, "http://x").searchParams);

describe("placesWithBoats", () => {
  it("offers only places with live boats, the towns first", () => {
    expect(labels([])).toEqual([]);
    expect(
      labels([
        boat({ regionId: "hamptons", ...SAG_HARBOR }),
        boat({ regionId: "connecticut", lat: 41.35, lng: -72.09 }),
        boat(NAPLES),
        boat(),
      ])
    ).toEqual(["Miami", "Naples", "Connecticut", "Hamptons"]);
  });

  it("opens each town's own area, headed with its own name", () => {
    const places = placesWithBoats([boat(), boat(NAPLES)], REGIONS);
    expect(places.map((p) => query(p.href).near)).toEqual(["Miami, FL, USA", "Naples, FL, USA"]);
    for (const { href } of TOWN_LINKS) {
      const box = query(href);
      expect(Number(box.ne_lat)).toBeGreaterThan(Number(box.sw_lat));
      expect(Number(box.ne_lng)).toBeGreaterThan(Number(box.sw_lng));
    }
    expect(new Set(TOWN_LINKS.map(({ href }) => query(href).near)).size).toBe(TOWN_LINKS.length);
  });

  it("opens a region's own boats, wherever they are and with or without a map point", () => {
    const boats = [boat({ regionId: "hamptons", lat: null, lng: null })];
    expect(placesWithBoats(boats, REGIONS)).toEqual([
      { label: "Hamptons", href: "/boats/search?region=hamptons", photo: null },
    ]);
  });

  it("leaves out a region that's off, and one a town already stands for", () => {
    expect(labels([boat({ regionId: "bahamas", lat: 25.05, lng: -77.35 })])).toEqual([]);
    expect(labels([boat()])).toEqual(["Miami"]);
    // No boat in the town itself: the region stands in.
    expect(labels([boat({ lat: 24.7, lng: -81.09 })])).toEqual(["Miami"]);
    expect(placesWithBoats([boat({ lat: 24.7, lng: -81.09 })], REGIONS)[0].href).toBe(
      "/boats/search?region=miami"
    );
  });

  it("takes the photo of the first of its boats that has one", () => {
    const boats = [boat(), boat({ photo: "a.jpg" }), boat({ photo: "b.jpg" })];
    expect(placesWithBoats(boats, REGIONS)[0].photo).toBe("a.jpg");
  });
});
