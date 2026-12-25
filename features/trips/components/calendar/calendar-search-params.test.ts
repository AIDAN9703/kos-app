import { describe, expect, it } from "vitest";
import { calendarHref, calendarSearchParams } from "./calendar-search-params";

/** The Calendar's region filter takes any region staff added, and an old link carries its own over. */
describe("the Calendar's ?region=", () => {
  it("is any region's id, and nothing when it can't be one", () => {
    expect(calendarSearchParams.region.parse("dominican-republic")).toBe("dominican-republic");
    expect(calendarSearchParams.region.parse("Not a region!")).toBeNull();
  });

  it("carries over from an old link with its month", () => {
    expect(calendarHref({ month: "2026-11", region: "hamptons" })).toBe(
      "/admin/calendar?from=2026-11-01&range=month&region=hamptons"
    );
  });
});
