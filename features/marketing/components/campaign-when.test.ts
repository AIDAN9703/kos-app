import { describe, expect, it } from "vitest";
import { goesAt, likelyAt, SEND_TIMES, whenProblem, type CampaignWhen } from "./campaign-when";

// Noon on Tue, Dec 22, 2026 in Miami.
const NOW = new Date("2026-12-22T17:00:00Z");
const on = (day: string | null, minutes: number | null = null): CampaignWhen => ({
  later: true,
  day,
  minutes,
});
const RIGHT_AWAY: CampaignWhen = { later: false, day: "2026-12-26", minutes: 600 };

describe("when a campaign goes", () => {
  it("offers half hours from 6:00 AM to 10:00 PM", () => {
    expect(SEND_TIMES[0]).toEqual({ minutes: 360, label: "6:00 AM" });
    expect(SEND_TIMES.find((t) => t.minutes === 750)?.label).toBe("12:30 PM");
    expect(SEND_TIMES.at(-1)).toEqual({ minutes: 1320, label: "10:00 PM" });
  });

  it("is the picked time in Miami, winter and summer", () => {
    expect(goesAt(on("2026-12-26", 600))?.toISOString()).toBe("2026-12-26T15:00:00.000Z");
    expect(goesAt(on("2027-07-04", 600))?.toISOString()).toBe("2027-07-04T14:00:00.000Z");
  });

  it("is no time at all right away, or while something is missing", () => {
    expect(goesAt(RIGHT_AWAY)).toBeNull();
    expect(goesAt(on("2026-12-26"))).toBeNull();
    expect(goesAt(on(null, 600))).toBeNull();
  });
});

describe("whenProblem", () => {
  const field = (when: CampaignWhen) => whenProblem(when, NOW)?.field ?? null;

  it("has nothing against right away, or a day and time ahead", () => {
    expect(whenProblem(RIGHT_AWAY, NOW)).toBeNull();
    expect(whenProblem(on("2026-12-26", 600), NOW)).toBeNull();
    expect(whenProblem(on("2026-12-22", 13 * 60), NOW)).toBeNull();
  });

  it("asks for the day, then the time: a planned day never guesses one", () => {
    expect(whenProblem(on(null), NOW)).toMatchObject({ field: "send-day", fix: "pick a day" });
    expect(whenProblem(on("2026-12-26"), NOW)).toMatchObject({
      field: "send-time",
      fix: "pick a time",
    });
  });

  it("sends a day that has passed, and a time that has today, back to be picked again", () => {
    expect(field(on("2026-12-21", 600))).toBe("send-day");
    expect(field(on("2026-12-22", 600))).toBe("send-time");
    // Miami's today, not UTC's: 11 PM on the 22nd is already the 23rd there.
    expect(whenProblem(on("2026-12-22"), new Date("2026-12-23T04:00:00Z"))?.message).toBe(
      "Pick a time."
    );
  });

  it("says a day is too far ahead before its time is asked for", () => {
    expect(whenProblem(on("2027-02-14"), NOW)).toMatchObject({
      field: "send-day",
      fix: "pick a sooner day",
    });
    expect(whenProblem(on("2027-02-14"), NOW)?.message).toContain("within the next 30 days");
    expect(field(on("2027-02-14", 600))).toBe("send-day");
  });
});

describe("likelyAt", () => {
  it("is now, the picked time, or the planned day's first time until one is picked", () => {
    expect(likelyAt(RIGHT_AWAY, NOW)).toBe(NOW);
    expect(likelyAt(on("2026-12-26", 600), NOW).toISOString()).toBe("2026-12-26T15:00:00.000Z");
    expect(likelyAt(on("2026-12-26"), NOW).toISOString()).toBe("2026-12-26T11:00:00.000Z");
    expect(likelyAt(on("2026-12-22"), NOW)).toBe(NOW);
  });
});
