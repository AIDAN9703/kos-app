import { describe, expect, it } from "vitest";
import {
  pickableRegions,
  regionClosedMessage,
  regionNameIn,
  regionOffBlocker,
  timezoneWords,
} from "./regions";

describe("regionOffBlocker", () => {
  it("lets a region with no live boats be turned off", () => {
    expect(regionOffBlocker({ name: "Greece", liveBoatCount: 0 })).toBeNull();
  });

  it("keeps a region with live boats on, and says why", () => {
    expect(regionOffBlocker({ name: "Chicago", liveBoatCount: 1 })).toBe(
      "Chicago has 1 live boat. Hide it or move it to another region first."
    );
    expect(regionOffBlocker({ name: "Miami", liveBoatCount: 156 })).toBe(
      "Miami has 156 live boats. Hide them or move them to another region first."
    );
  });
});

describe("pickableRegions", () => {
  const regions = [
    { id: "miami", name: "Miami", isActive: true },
    { id: "chicago", name: "Chicago", isActive: true },
    { id: "connecticut", name: "Connecticut", isActive: true },
    { id: "greece", name: "Greece", isActive: false },
  ];

  it("offers only the active regions, in their order", () => {
    expect(pickableRegions(regions).map((r) => r.id)).toEqual(["miami", "chicago", "connecticut"]);
    expect(pickableRegions(regions, null).map((r) => r.id)).toEqual([
      "miami",
      "chicago",
      "connecticut",
    ]);
    expect(pickableRegions(regions, "chicago").map((r) => r.id)).toEqual([
      "miami",
      "chicago",
      "connecticut",
    ]);
  });

  it("keeps an off region that's already chosen, in its place", () => {
    expect(pickableRegions(regions, "greece").map((r) => r.id)).toEqual([
      "miami",
      "chicago",
      "connecticut",
      "greece",
    ]);
    const offFirst = [{ ...regions[3] }, ...regions.slice(0, 3)];
    expect(pickableRegions(offFirst, "greece")[0].id).toBe("greece");
  });

  it("offers nothing when every region is off and none is chosen", () => {
    expect(pickableRegions(regions.map((r) => ({ ...r, isActive: false })))).toEqual([]);
  });
});

describe("regionNameIn", () => {
  it("names a region from the list, off ones included, else shows its id", () => {
    const regions = [
      { id: "miami", name: "Miami" },
      { id: "greece", name: "Greece" },
    ];
    expect(regionNameIn(regions, "greece")).toBe("Greece");
    expect(regionNameIn([], "chicago")).toBe("chicago");
  });
});

describe("regionClosedMessage", () => {
  it("lets new records into a region that's on, or none", () => {
    expect(regionClosedMessage({ name: "Miami", isActive: true }, "trips", "staff")).toBeNull();
    expect(regionClosedMessage(null, "leads", "public")).toBeNull();
  });

  it("refuses new records in an off region, and tells staff where to turn it on", () => {
    expect(regionClosedMessage({ name: "Greece", isActive: false }, "boats", "public")).toBe(
      "KOS isn't taking new boats in Greece right now."
    );
    expect(regionClosedMessage({ name: "Greece", isActive: false }, "leads", "staff")).toBe(
      "KOS isn't taking new leads in Greece right now. Turn it on in Settings > Regions first."
    );
  });
});

describe("timezoneWords", () => {
  it("names a region's clock in words", () => {
    expect(timezoneWords("America/New_York")).toBe("Eastern time");
    expect(timezoneWords("America/Chicago")).toBe("Central time");
    expect(timezoneWords("Europe/Athens")).toBe("Eastern European time");
  });

  it("keeps the id when the zone has no name", () => {
    expect(timezoneWords("Not/AZone")).toBe("Not/AZone");
  });
});
