import { describe, expect, it } from "vitest";
import { busyWindow } from "./busy-window";

const start = new Date("2026-07-10T14:00:00Z");
const end = new Date("2026-07-10T18:00:00Z");

describe("busyWindow", () => {
  it("pads only the end, by the turnaround", () => {
    expect(busyWindow(start, end, 90)).toEqual({
      startsAt: start,
      endsAt: end,
      busyUntil: new Date("2026-07-10T19:30:00Z"),
    });
  });

  it("ends at the real end with no turnaround", () => {
    expect(busyWindow(start, end, 0).busyUntil).toEqual(end);
  });

  it("lets the next trip start at the padded end, never doubling the gap", () => {
    const first = busyWindow(start, end, 60);
    const second = busyWindow(first.busyUntil, new Date("2026-07-10T23:00:00Z"), 60);
    expect(second.startsAt).toEqual(first.busyUntil);
    expect(second.startsAt.getTime() - first.endsAt.getTime()).toBe(60 * 60_000);
  });

  it("returns new dates, not the ones passed in", () => {
    const w = busyWindow(start, end, 30);
    expect(w.startsAt).not.toBe(start);
    expect(w.endsAt).not.toBe(end);
  });

  it("refuses a bad range or turnaround", () => {
    expect(() => busyWindow(end, start, 30)).toThrow(/end after it starts/);
    expect(() => busyWindow(start, start, 30)).toThrow(/end after it starts/);
    expect(() => busyWindow(new Date(Number.NaN), end, 30)).toThrow(/end after it starts/);
    expect(() => busyWindow(start, end, -5)).toThrow(/turnaroundMinutes/);
    expect(() => busyWindow(start, end, 7.5)).toThrow(/turnaroundMinutes/);
  });
});
