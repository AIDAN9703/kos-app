import { describe, expect, it } from "vitest";
import {
  clockLabel,
  compactTimeLabel,
  dateLabel,
  formatSlotLength,
  formatStartMinute,
  parseSlotLength,
  parseStartMinute,
  shortClockLabel,
  slotLengthLabel,
  slotOf,
  slotRangeLabel,
  slotWindow,
  spanLabel,
  startChoices,
} from "./slot";

const MIAMI = "America/New_York";

describe("slot lengths", () => {
  it("reads and writes them for the URL", () => {
    expect(parseSlotLength("4")).toBe(4);
    expect(parseSlotLength("day")).toBe("day");
    expect(parseSlotLength("24")).toBeNull();
    expect(parseSlotLength("0")).toBeNull();
    expect(parseSlotLength("four")).toBeNull();
    expect(parseSlotLength(null)).toBeNull();
    expect(formatSlotLength(6)).toBe("6");
    expect(formatSlotLength("day")).toBe("day");
  });

  it("labels them short for the calendar and long for the composer", () => {
    expect(slotLengthLabel(4, "short")).toBe("4h");
    expect(slotLengthLabel(4, "long")).toBe("4 hours");
    expect(slotLengthLabel(1, "long")).toBe("1 hour");
    expect(slotLengthLabel("day", "short")).toBe("Day");
  });
});

describe("start times", () => {
  it("reads HH:MM and writes it back", () => {
    expect(parseStartMinute("10:00")).toBe(600);
    expect(parseStartMinute("9:30")).toBe(570);
    expect(parseStartMinute("24:00")).toBeNull();
    expect(parseStartMinute("10:75")).toBeNull();
    expect(parseStartMinute("ten")).toBeNull();
    expect(formatStartMinute(570)).toBe("09:30");
  });

  it("offers every half hour from 6 AM to 10 PM", () => {
    const choices = startChoices();
    expect(choices[0]).toBe(360);
    expect(choices[choices.length - 1]).toBe(1320);
    expect(choices).toHaveLength(33);
  });

  it("says the clock in words", () => {
    expect(clockLabel(600)).toBe("10:00 AM");
    expect(clockLabel(0)).toBe("12:00 AM");
    expect(clockLabel(750)).toBe("12:30 PM");
    expect(shortClockLabel(840)).toBe("2 PM");
    expect(shortClockLabel(870)).toBe("2:30 PM");
  });

  it("says a slot's range briefly", () => {
    expect(slotRangeLabel(840, 4)).toBe("2–6 PM");
    expect(slotRangeLabel(600, 4)).toBe("10 AM–2 PM");
    expect(slotRangeLabel(570, 2)).toBe("9:30–11:30 AM");
    expect(slotRangeLabel(1260, 4)).toBe("9 PM–1 AM");
    expect(slotRangeLabel(840, "day")).toBe("2 PM");
  });
});

describe("slotWindow and slotOf", () => {
  it("puts 10 AM for 4 hours on the boat's clock", () => {
    const w = slotWindow("2026-11-21", 600, 4, MIAMI);
    expect(w.startsAt.toISOString()).toBe("2026-11-21T15:00:00.000Z");
    expect(w.endsAt.toISOString()).toBe("2026-11-21T19:00:00.000Z");
  });

  it("ends a Day at the same clock time tomorrow, across a DST change", () => {
    const w = slotWindow("2026-10-31", 600, "day", MIAMI);
    expect(w.endsAt.getTime() - w.startsAt.getTime()).toBe(25 * 3_600_000);
    expect(slotOf(w.startsAt, w.endsAt, MIAMI)).toEqual({ date: "2026-10-31", startMinute: 600, length: "day" });
  });

  it("reads a trip's slot back, or none for an odd length", () => {
    const w = slotWindow("2026-11-21", 600, 4, MIAMI);
    expect(slotOf(w.startsAt, w.endsAt, MIAMI)).toEqual({ date: "2026-11-21", startMinute: 600, length: 4 });
    expect(slotOf(w.startsAt, new Date(w.startsAt.getTime() + 90 * 60_000), MIAMI)).toBeNull();
    expect(slotOf(w.startsAt, w.startsAt, MIAMI)).toBeNull();
  });
});

describe("labels", () => {
  it("says a span within the day without weekdays, else with them", () => {
    const start = new Date("2026-11-21T14:00:00Z");
    expect(spanLabel(start, new Date("2026-11-21T20:00:00Z"), MIAMI, "2026-11-21")).toBe("9 AM–3 PM");
    expect(spanLabel(start, new Date("2026-11-22T05:00:00Z"), MIAMI, "2026-11-21")).toBe("9 AM–12 AM");
    expect(spanLabel(start, new Date("2026-11-22T20:00:00Z"), MIAMI, "2026-11-21")).toBe("Sat 9 AM–Sun 3 PM");
  });

  it("writes the calendar's compact clock and a date", () => {
    expect(compactTimeLabel(new Date("2026-11-21T15:00:00Z"), MIAMI)).toBe("10a");
    expect(compactTimeLabel(new Date("2026-11-21T19:30:00Z"), MIAMI)).toBe("2:30p");
    expect(dateLabel("2026-11-21")).toBe("Sat, Nov 21");
  });
});
