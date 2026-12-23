import { describe, expect, it } from "vitest";
import { EVENT_TYPES, type EventType } from "./event-types";

describe("EVENT_TYPES", () => {
  const values = Object.values(EVENT_TYPES);

  it("has one distinct string per type", () => {
    expect(new Set(values).size).toBe(values.length);
    expect(values.length).toBe(103);
  });

  it("names every type area.what, in snake case", () => {
    for (const v of values) expect(v).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });

  it("types migrated history too", () => {
    const migrated: EventType[] = [
      "booking.status_changed",
      "legacy.status_changed",
      EVENT_TYPES.PRICED,
    ];
    expect(migrated).toHaveLength(3);
  });
});
