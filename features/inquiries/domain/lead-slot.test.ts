import { describe, expect, it } from "vitest";
import { leadSlot } from "./lead-slot";

const base = {
  preferredDate: "2026-11-21",
  preferredTimeOfDay: null,
  durationHours: null,
  durationDays: null,
  guestCount: 12,
  regionId: "miami" as const,
};

describe("leadSlot (Free boats on the lead face)", () => {
  it("is nothing until they give a date", () => {
    expect(leadSlot({ ...base, preferredDate: null })).toBeNull();
  });

  it("starts at 10 AM for 4 hours unless they said otherwise", () => {
    expect(leadSlot(base)).toEqual({ date: "2026-11-21", startMinute: 600, length: 4, guests: 12, regionId: "miami" });
  });

  it("reads the time of day, the length and the group they gave", () => {
    expect(leadSlot({ ...base, preferredTimeOfDay: "AFTERNOON", durationHours: 6 })).toMatchObject({
      startMinute: 840,
      length: 6,
    });
    expect(leadSlot({ ...base, preferredTimeOfDay: "EVENING" })).toMatchObject({ startMinute: 1080 });
    expect(leadSlot({ ...base, preferredTimeOfDay: "FLEXIBLE" })).toMatchObject({ startMinute: 600 });
    expect(leadSlot({ ...base, durationDays: 2, durationHours: 4 })).toMatchObject({ length: "day" });
    expect(leadSlot({ ...base, durationHours: 30 })).toMatchObject({ length: 4 });
    expect(leadSlot({ ...base, guestCount: null, regionId: null })).toMatchObject({ guests: 1, regionId: null });
  });
});
