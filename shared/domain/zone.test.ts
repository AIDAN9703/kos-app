import { describe, expect, it, vi } from "vitest";
import { awayZone, sameClock, teamTime, withZone, withZoneIfAway, zoneLabel } from "./zone";

const NY = "America/New_York";
const CHICAGO = "America/Chicago";
const ATHENS = "Europe/Athens";
const SANTO_DOMINGO = "America/Santo_Domingo";
const NASSAU = "America/Nassau";
const winter = new Date("2027-01-15T19:15:00Z"); // 2:15 PM in Miami
const summer = new Date("2027-07-15T18:15:00Z"); // 2:15 PM in Miami

describe("zoneLabel", () => {
  it("uses the short name people know", () => {
    expect(zoneLabel(winter, NY)).toBe("EST");
    expect(zoneLabel(summer, NY)).toBe("EDT");
    expect(zoneLabel(winter, CHICAGO)).toBe("CST");
    expect(zoneLabel(winter, SANTO_DOMINGO)).toBe("AST");
    expect(zoneLabel(winter, NASSAU)).toBe("EST");
  });

  it("names the city where there's no short name, never GMT+2", () => {
    expect(zoneLabel(winter, ATHENS)).toBe("Athens time");
    expect(zoneLabel(summer, ATHENS)).toBe("Athens time");
    expect(zoneLabel(winter, "Asia/Ho_Chi_Minh")).toBe("Ho Chi Minh time");
  });
});

describe("a browser in another language", () => {
  it("still reads EST", () => {
    // The language Intl falls back to is the reader's: British English says GMT-5 for Miami.
    const { DateTimeFormat } = Intl;
    const british = function (locale?: string, options?: Intl.DateTimeFormatOptions) {
      return new DateTimeFormat(locale ?? "en-GB", options);
    };
    vi.stubGlobal("Intl", { ...Intl, DateTimeFormat: Object.assign(british, DateTimeFormat) });
    try {
      expect(zoneLabel(winter, NY)).toBe("EST");
      expect(zoneLabel(winter, CHICAGO)).toBe("CST");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("sameClock", () => {
  it("compares clocks at the moment, not zone names", () => {
    expect(sameClock(winter, NY, NASSAU)).toBe(true);
    expect(sameClock(summer, NY, SANTO_DOMINGO)).toBe(true);
    expect(sameClock(winter, NY, SANTO_DOMINGO)).toBe(false);
  });
});

describe("the three rules", () => {
  it("always names the zone for a guest or an owner", () => {
    expect(withZone(winter, NY, "EEE h:mm a")).toBe("Fri 2:15 PM EST");
    expect(withZone(winter, ATHENS, "h:mm a")).toBe("9:15 PM Athens time");
  });

  it("names it for staff only when the boat is on another clock", () => {
    expect(withZoneIfAway(winter, NY, "h:mm a")).toBe("2:15 PM");
    expect(withZoneIfAway(winter, NASSAU, "h:mm a")).toBe("2:15 PM");
    expect(withZoneIfAway(winter, CHICAGO, "h:mm a")).toBe("1:15 PM CST");
    expect(withZoneIfAway(winter, SANTO_DOMINGO, "h:mm a")).toBe("3:15 PM AST");
    expect(withZoneIfAway(summer, SANTO_DOMINGO, "h:mm a")).toBe("2:15 PM");
    expect(awayZone(winter, NY)).toBeNull();
  });

  it("puts a deadline staff act on on the team's clock", () => {
    expect(teamTime(winter, "h:mm a")).toBe("2:15 PM");
    expect(teamTime(winter, "h:mm a", NASSAU)).toBe("2:15 PM");
    expect(teamTime(winter, "h:mm a", ATHENS)).toBe("2:15 PM EST");
  });
});
