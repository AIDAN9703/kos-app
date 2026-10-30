import { describe, expect, it } from "vitest";

import { ADMIN_STEP_UP_HOURS, stepUpStillValid } from "./step-up";

const NOW = new Date("2026-10-30T12:00:00Z");
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

describe("stepUpStillValid", () => {
  it("counts a step-up for 12 hours", () => {
    expect(ADMIN_STEP_UP_HOURS).toBe(12);
    expect(stepUpStillValid(hoursAgo(0), NOW)).toBe(true);
    expect(stepUpStillValid(hoursAgo(11.9), NOW)).toBe(true);
    expect(stepUpStillValid(hoursAgo(12), NOW)).toBe(true);
  });

  it("asks again once the stamp is older than that", () => {
    expect(stepUpStillValid(new Date(hoursAgo(12).getTime() - 1), NOW)).toBe(false);
    expect(stepUpStillValid(hoursAgo(24 * 30), NOW)).toBe(false);
  });

  it("reads the stamp as the proxy gets it too (a string)", () => {
    expect(stepUpStillValid(hoursAgo(1).toISOString(), NOW)).toBe(true);
    expect(stepUpStillValid(hoursAgo(13).toISOString(), NOW)).toBe(false);
  });

  it("never counts a missing or unreadable stamp", () => {
    expect(stepUpStillValid(null, NOW)).toBe(false);
    expect(stepUpStillValid(undefined, NOW)).toBe(false);
    expect(stepUpStillValid("", NOW)).toBe(false);
    expect(stepUpStillValid("not a time", NOW)).toBe(false);
  });
});
