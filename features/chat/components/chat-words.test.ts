import { describe, expect, it } from "vitest";
import {
  dayDividerWords,
  lastWords,
  lineTime,
  readerClock,
  startWords,
  whenWords,
} from "./chat-words";

const ZONE = "America/New_York";
const ATHENS = "Europe/Athens";
const NOW = new Date("2026-11-07T15:00:00Z"); // Sat, Nov 7, 10:00 AM in Miami

describe("readerClock", () => {
  // A message about a trip in Greece, posted at 4:00 PM in Miami and read there at 6:00 PM.
  const posted = new Date("2026-12-25T21:00:00Z");
  const read = new Date("2026-12-25T23:00:00Z");

  it("stamps the team's lines on the team's clock, wherever the boat is", () => {
    expect(lineTime(posted, "team", ATHENS)).toBe("4:00 PM");
    expect(lastWords(posted, read, "team", ATHENS)).toBe("4:00 PM");
    expect(dayDividerWords(posted, read, readerClock("team", ATHENS))).toBe("Today");
  });

  it("stamps the guest's on their trip's, and says which clock that is", () => {
    expect(lineTime(posted, "guest", ATHENS)).toBe("11:00 PM Athens time");
    expect(lineTime(posted, "guest", ZONE)).toBe("4:00 PM EST");
    expect(lastWords(posted, read, "guest", ATHENS)).toBe("Fri, Dec 25");
    expect(lastWords(posted, posted, "guest", ATHENS)).toBe("11:00 PM Athens time");
  });
});

describe("whenWords", () => {
  it("says the meridiem once when both ends share it", () => {
    expect(
      whenWords(new Date("2026-11-12T11:00:00Z"), new Date("2026-11-12T15:00:00Z"), ZONE, NOW)
    ).toBe("Thu, Nov 12, 6:00–10:00 AM EST");
  });

  it("says both meridiems across noon", () => {
    expect(
      whenWords(new Date("2026-11-12T16:00:00Z"), new Date("2026-11-12T18:00:00Z"), ZONE, NOW)
    ).toBe("Thu, Nov 12, 11:00 AM–1:00 PM EST");
  });

  it("adds the year for another year", () => {
    expect(
      whenWords(new Date("2027-01-08T15:00:00Z"), new Date("2027-01-08T19:00:00Z"), ZONE, NOW)
    ).toBe("Fri, Jan 8, 2027, 10:00 AM–2:00 PM EST");
  });

  it("reads a trip into the next day as the trip screens do", () => {
    expect(
      whenWords(new Date("2026-11-13T01:00:00Z"), new Date("2026-11-13T05:00:00Z"), ZONE, NOW)
    ).toBe("Thu, Nov 12 · 8:00 PM–midnight EST");
  });

  it("names a zone with no short name by its city", () => {
    expect(
      whenWords(new Date("2026-11-12T07:00:00Z"), new Date("2026-11-12T11:00:00Z"), ATHENS, NOW)
    ).toBe("Thu, Nov 12, 9:00 AM–1:00 PM Athens time");
  });
});

describe("startWords", () => {
  it("is the day and the start time", () => {
    expect(startWords(new Date("2026-11-12T11:00:00Z"), ZONE, NOW)).toBe("Thu, Nov 12, 6:00 AM");
  });

  it("names the zone when the boat's clock isn't the team's", () => {
    expect(startWords(new Date("2026-11-12T16:00:00Z"), "America/Chicago", NOW)).toBe(
      "Thu, Nov 12, 10:00 AM CST"
    );
  });
});
