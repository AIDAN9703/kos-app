import { describe, expect, it } from "vitest";
import { atDailyLimit, limitsSince } from "./ai-limits";

describe("the daily limits", () => {
  it("stop a person at theirs", () => {
    expect(atDailyLimit("STUDIO", { person: 29, company: 29 })).toBe(false);
    expect(atDailyLimit("STUDIO", { person: 30, company: 30 })).toBe(true);
    expect(atDailyLimit("AGENT", { person: 59, company: 59 })).toBe(false);
    expect(atDailyLimit("AGENT", { person: 60, company: 60 })).toBe(true);
  });

  it("stop everyone at the company's", () => {
    expect(atDailyLimit("STUDIO", { person: 0, company: 99 })).toBe(false);
    expect(atDailyLimit("STUDIO", { person: 0, company: 100 })).toBe(true);
    expect(atDailyLimit("AGENT", { person: 0, company: 200 })).toBe(true);
  });

  it("start over at midnight Eastern, in winter and in summer", () => {
    expect(limitsSince(new Date("2026-12-24T04:59:00Z"))).toEqual(new Date("2026-12-23T05:00:00Z"));
    expect(limitsSince(new Date("2026-12-24T05:00:00Z"))).toEqual(new Date("2026-12-24T05:00:00Z"));
    expect(limitsSince(new Date("2026-07-04T15:00:00Z"))).toEqual(new Date("2026-07-04T04:00:00Z"));
  });
});
