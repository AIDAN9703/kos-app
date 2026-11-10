import { describe, expect, it } from "vitest";
import { startWords, whenWords } from "./chat-words";

const ZONE = "America/New_York";
const NOW = new Date("2026-11-07T15:00:00Z"); // Sat, Nov 7, 10:00 AM in Miami

describe("whenWords", () => {
  it("says the meridiem once when both ends share it", () => {
    expect(
      whenWords(new Date("2026-11-12T11:00:00Z"), new Date("2026-11-12T15:00:00Z"), ZONE, NOW)
    ).toBe("Thu, Nov 12, 6:00–10:00 AM");
  });

  it("says both meridiems across noon", () => {
    expect(
      whenWords(new Date("2026-11-12T16:00:00Z"), new Date("2026-11-12T18:00:00Z"), ZONE, NOW)
    ).toBe("Thu, Nov 12, 11:00 AM–1:00 PM");
  });

  it("adds the year for another year", () => {
    expect(
      whenWords(new Date("2027-01-08T15:00:00Z"), new Date("2027-01-08T19:00:00Z"), ZONE, NOW)
    ).toBe("Fri, Jan 8, 2027, 10:00 AM–2:00 PM");
  });

  it("reads a trip into the next day as the trip screens do", () => {
    expect(
      whenWords(new Date("2026-11-13T01:00:00Z"), new Date("2026-11-13T05:00:00Z"), ZONE, NOW)
    ).toBe("Thu, Nov 12 · 8:00 PM–midnight");
  });
});

describe("startWords", () => {
  it("is the day and the start time", () => {
    expect(startWords(new Date("2026-11-12T11:00:00Z"), ZONE, NOW)).toBe("Thu, Nov 12, 6:00 AM");
  });
});
