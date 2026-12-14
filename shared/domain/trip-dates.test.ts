import { describe, expect, it } from "vitest";
import { countedBoats, sailsAt, tripSpan } from "./trip-dates";

const at = (iso: string) => new Date(iso);
const boat = (s: string, e: string, removed = false) => ({
  startsAt: at(s),
  endsAt: at(e),
  removedAt: removed ? at("2026-10-01T00:00:00Z") : null,
});

const sat = boat("2026-10-24T14:00:00Z", "2026-10-24T18:00:00Z");
const sun = boat("2026-10-25T14:00:00Z", "2026-10-25T20:00:00Z");
const droppedFri = boat("2026-10-23T14:00:00Z", "2026-10-23T18:00:00Z", true);
const droppedThu = boat("2026-10-22T14:00:00Z", "2026-10-22T18:00:00Z", true);

describe("tripSpan", () => {
  it("spans the boats still on the trip", () => {
    expect(tripSpan([sat, droppedFri, sun])).toEqual({
      firstStartAt: at("2026-10-24T14:00:00Z"),
      lastEndAt: at("2026-10-25T20:00:00Z"),
    });
  });

  it("is null with no boat left", () => {
    expect(tripSpan([])).toBeNull();
    expect(tripSpan([droppedFri])).toBeNull();
  });
});

describe("countedBoats", () => {
  it("is the boats still on the trip", () => {
    expect(countedBoats([sat, droppedFri, sun])).toEqual([sat, sun]);
  });

  it("is every boat once they're all dropped", () => {
    expect(countedBoats([droppedFri, droppedThu])).toEqual([droppedFri, droppedThu]);
    expect(countedBoats([])).toEqual([]);
  });
});

describe("sailsAt", () => {
  it("is the first start of the boats still on the trip", () => {
    expect(sailsAt([sun, droppedFri, sat])).toEqual(at("2026-10-24T14:00:00Z"));
  });

  it("falls back to the dropped boats once none is left", () => {
    expect(sailsAt([droppedFri, droppedThu])).toEqual(at("2026-10-22T14:00:00Z"));
  });

  it("is null only with no boat at all", () => {
    expect(sailsAt([])).toBeNull();
  });
});
