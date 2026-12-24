import { describe, expect, it } from "vitest";
import {
  goesAt,
  likelyAt,
  SEND_TIMES,
  timesWith,
  whenProblems,
  type CampaignWhen,
} from "./campaign-when";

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
    expect(timesWith(600)).toBe(SEND_TIMES);
    expect(timesWith(607)[9]).toEqual({ minutes: 607, label: "10:07 AM" });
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

describe("whenProblems", () => {
  /** Each problem as "field: what it's called". */
  const said = (when: CampaignWhen, now = NOW) =>
    whenProblems(when, now).map((p) => `${p.field}: ${p.what}`);

  it("has nothing against right away, or a day and time ahead", () => {
    expect(whenProblems(RIGHT_AWAY, NOW)).toEqual([]);
    expect(whenProblems(on("2026-12-26", 600), NOW)).toEqual([]);
    expect(whenProblems(on("2026-12-22", 13 * 60), NOW)).toEqual([]);
  });

  it("asks for the date and the time at once, or for the one that's empty", () => {
    expect(whenProblems(on(null), NOW)).toEqual([
      { field: "send-day", message: "Select a date.", what: "send date", missing: true },
      { field: "send-time", message: "Select a time.", what: "send time", missing: true },
    ]);
    expect(said(on(null, 600))).toEqual(["send-day: send date"]);
    // A planned day never guesses a time.
    expect(said(on("2026-12-26"))).toEqual(["send-time: send time"]);
  });

  it("sends a day that has passed, and a time that has today, back to be picked again", () => {
    expect(said(on("2026-12-21", 600))).toEqual(["send-day: Send date has passed"]);
    expect(said(on("2026-12-21"))).toEqual([
      "send-day: Send date has passed",
      "send-time: send time",
    ]);
    expect(said(on("2026-12-22", 600))).toEqual(["send-time: Send time too soon"]);
    // Miami's today, not UTC's: 11 PM on the 22nd is already the 23rd there.
    expect(said(on("2026-12-22"), new Date("2026-12-23T04:00:00Z"))).toEqual([
      "send-time: send time",
    ]);
  });

  it("says a day is too far ahead instead of asking for its time", () => {
    const tooFar = ["send-day: Send date too far ahead"];
    expect(said(on("2027-02-14"))).toEqual(tooFar);
    expect(said(on("2027-02-14", 600))).toEqual(tooFar);
    expect(whenProblems(on("2027-02-14"), NOW)[0].message).toContain("within the next 30 days");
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
