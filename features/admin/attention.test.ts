import { describe, expect, it } from "vitest";
import { relativeTo } from "./attention";

const now = new Date("2026-10-22T15:00:00Z");
const hours = (h: number) => new Date(now.getTime() + h * 3_600_000);

describe("relativeTo", () => {
  it("reads minutes, hours and days, ahead or behind", () => {
    expect(relativeTo(now, now)).toBe("now");
    expect(relativeTo(new Date(now.getTime() + 12 * 60_000), now)).toBe("in 12m");
    expect(relativeTo(hours(-3), now)).toBe("3h ago");
    expect(relativeTo(hours(47), now)).toBe("in 47h");
    expect(relativeTo(hours(-72), now)).toBe("3d ago");
  });
});
