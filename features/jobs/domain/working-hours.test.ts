import { describe, expect, it } from "vitest";
import { addWorkingHours, declineEscalatesAt } from "./working-hours";

const NY = "America/New_York";

describe("addWorkingHours", () => {
  it("counts within one working day", () => {
    // 10:00 AM EDT + 4 working hours = 2:00 PM.
    expect(addWorkingHours(new Date("2026-10-27T14:00:00Z"), 4, NY).toISOString()).toBe("2026-10-27T18:00:00.000Z");
  });

  it("carries what's left past 6 PM to 9 AM the next day, weekends included", () => {
    // Sat 4:00 PM EDT: 2 hours today, 2 more from Sun 9 AM = Sun 11 AM.
    expect(addWorkingHours(new Date("2026-10-24T20:00:00Z"), 4, NY).toISOString()).toBe("2026-10-25T15:00:00.000Z");
  });

  it("starts the clock at 9 AM for a no at night", () => {
    // 11:30 PM EDT → 9 AM next day + 4 = 1 PM.
    expect(addWorkingHours(new Date("2026-10-28T03:30:00Z"), 4, NY).toISOString()).toBe("2026-10-28T17:00:00.000Z");
  });

  it("follows the clock change", () => {
    // Sat Oct 31 5 PM EDT: 1 hour, then Sun Nov 1 (EST) 9 AM + 3 = noon EST.
    expect(addWorkingHours(new Date("2026-10-31T21:00:00Z"), 4, NY).toISOString()).toBe("2026-11-01T17:00:00.000Z");
  });

  it("returns the start for no hours", () => {
    const at = new Date("2026-10-27T14:00:00Z");
    expect(addWorkingHours(at, 0, NY)).toBe(at);
  });
});

describe("declineEscalatesAt", () => {
  it("is 4 working hours after the no", () => {
    expect(declineEscalatesAt(new Date("2026-10-27T20:00:00Z"), NY).toISOString()).toBe("2026-10-28T15:00:00.000Z");
  });
});
