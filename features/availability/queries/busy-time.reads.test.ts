import { describe, expect, it } from "vitest";
import { dayStatuses, mergeWindows } from "./busy-time.reads";

const NY = "America/New_York";
const at = (iso: string) => new Date(iso);
const w = (from: string, to: string) => ({ startsAt: at(from), busyUntil: at(to) });

describe("mergeWindows", () => {
  it("sorts and joins overlapping and touching windows", () => {
    const input = [
      w("2026-07-10T18:00:00Z", "2026-07-10T19:00:00Z"),
      w("2026-07-10T14:00:00Z", "2026-07-10T16:00:00Z"),
      w("2026-07-10T15:00:00Z", "2026-07-10T17:00:00Z"),
      w("2026-07-10T17:00:00Z", "2026-07-10T17:30:00Z"),
      w("2026-07-10T15:30:00Z", "2026-07-10T15:45:00Z"),
    ];
    expect(mergeWindows(input)).toEqual([
      w("2026-07-10T14:00:00Z", "2026-07-10T17:30:00Z"),
      w("2026-07-10T18:00:00Z", "2026-07-10T19:00:00Z"),
    ]);
  });

  it("leaves what it was given alone", () => {
    const input = [
      w("2026-07-10T15:00:00Z", "2026-07-10T17:00:00Z"),
      w("2026-07-10T14:00:00Z", "2026-07-10T16:00:00Z"),
    ];
    const copy = input.map((x) => ({ ...x }));
    mergeWindows(input);
    expect(input).toEqual(copy);
  });

  it("returns nothing for nothing", () => {
    expect(mergeWindows([])).toEqual([]);
  });
});

describe("dayStatuses", () => {
  const base = {
    timezone: NY,
    operatingStartMinute: null,
    operatingEndMinute: null,
    now: at("2026-07-01T12:00:00Z"),
  };

  it("reads free, partly taken and fully taken days on the boat's clock", () => {
    const out = dayStatuses({
      ...base,
      days: ["2026-07-10", "2026-07-11", "2026-07-12"],
      windows: [
        w("2026-07-10T14:00:00Z", "2026-07-10T18:00:00Z"),
        // Local midnight to local midnight (EDT is UTC−4).
        w("2026-07-11T04:00:00Z", "2026-07-12T04:00:00Z"),
      ],
    });
    expect(out).toEqual([
      { date: "2026-07-10", status: "partial" },
      { date: "2026-07-11", status: "busy" },
      { date: "2026-07-12", status: "available" },
    ]);
  });

  it("counts a day as busy when windows that touch cover it together", () => {
    const out = dayStatuses({
      ...base,
      days: ["2026-07-11"],
      windows: [
        w("2026-07-11T10:00:00Z", "2026-07-12T04:00:00Z"),
        w("2026-07-11T03:00:00Z", "2026-07-11T10:00:00Z"),
      ],
    });
    expect(out).toEqual([{ date: "2026-07-11", status: "busy" }]);
  });

  it("looks only at operating hours when the boat has them", () => {
    const hours = { ...base, operatingStartMinute: 9 * 60, operatingEndMinute: 17 * 60 };
    const out = dayStatuses({
      ...hours,
      days: ["2026-07-10", "2026-07-11", "2026-07-12"],
      windows: [
        // 9:00–17:00 local: the whole open day.
        w("2026-07-10T13:00:00Z", "2026-07-10T21:00:00Z"),
        // 18:00–20:00 local: after closing.
        w("2026-07-11T22:00:00Z", "2026-07-12T00:00:00Z"),
        // 12:00–14:00 local.
        w("2026-07-12T16:00:00Z", "2026-07-12T18:00:00Z"),
      ],
    });
    expect(out).toEqual([
      { date: "2026-07-10", status: "busy" },
      { date: "2026-07-11", status: "available" },
      { date: "2026-07-12", status: "partial" },
    ]);
  });

  it("starts today's bookable part now", () => {
    const hours = { ...base, operatingStartMinute: 9 * 60, operatingEndMinute: 17 * 60 };
    // 15:00 local; the boat is taken from 15:00 to 17:00.
    const busyRest = dayStatuses({
      ...hours,
      now: at("2026-07-10T19:00:00Z"),
      days: ["2026-07-10"],
      windows: [w("2026-07-10T19:00:00Z", "2026-07-10T21:00:00Z")],
    });
    expect(busyRest).toEqual([{ date: "2026-07-10", status: "busy" }]);
    // A morning trip that's already over doesn't make the afternoon partial.
    const freeRest = dayStatuses({
      ...hours,
      now: at("2026-07-10T19:00:00Z"),
      days: ["2026-07-10"],
      windows: [w("2026-07-10T13:00:00Z", "2026-07-10T16:00:00Z")],
    });
    expect(freeRest).toEqual([{ date: "2026-07-10", status: "available" }]);
    // After closing nothing can start today.
    const closed = dayStatuses({
      ...hours,
      now: at("2026-07-10T22:00:00Z"),
      days: ["2026-07-10"],
      windows: [],
    });
    expect(closed).toEqual([{ date: "2026-07-10", status: "busy" }]);
  });

  it("handles a day that's 23 hours long (DST starts)", () => {
    const out = dayStatuses({
      ...base,
      now: at("2026-03-01T00:00:00Z"),
      days: ["2026-03-08"],
      // Midnight EST to midnight EDT.
      windows: [w("2026-03-08T05:00:00Z", "2026-03-09T04:00:00Z")],
    });
    expect(out).toEqual([{ date: "2026-03-08", status: "busy" }]);
  });
});
