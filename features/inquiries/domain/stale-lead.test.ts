import { describe, expect, it } from "vitest";
import { staleLeadWhy, type StaleLeadFacts } from "./stale-lead";

const NOW = new Date("2026-10-27T13:00:00Z");
const DAY = 86_400_000;

function lead(over: Partial<StaleLeadFacts> = {}): StaleLeadFacts {
  return {
    status: "REPLIED",
    lastActivityAt: new Date(NOW.getTime() - 2 * DAY),
    preferredDate: null,
    dateFlexible: false,
    timezone: "America/New_York",
    ...over,
  };
}

describe("staleLeadWhy", () => {
  it("closes a lead quiet for 21 days, not 20", () => {
    expect(staleLeadWhy(lead({ lastActivityAt: new Date(NOW.getTime() - 21 * DAY) }), NOW)).toBe("QUIET");
    expect(staleLeadWhy(lead({ lastActivityAt: new Date(NOW.getTime() - 20 * DAY) }), NOW)).toBeNull();
  });

  it("closes a lead whose fixed date passed with nothing since", () => {
    expect(staleLeadWhy(lead({ preferredDate: "2026-10-24", lastActivityAt: new Date("2026-10-20T15:00:00Z") }), NOW)).toBe(
      "DATE_PASSED"
    );
    // Today's date hasn't passed.
    expect(staleLeadWhy(lead({ preferredDate: "2026-10-27" }), NOW)).toBeNull();
  });

  it("keeps it open when staff worked it after the date, or the date was flexible", () => {
    expect(
      staleLeadWhy(lead({ preferredDate: "2026-10-24", lastActivityAt: new Date("2026-10-26T15:00:00Z") }), NOW)
    ).toBeNull();
    expect(
      staleLeadWhy(
        lead({ preferredDate: "2026-10-24", dateFlexible: true, lastActivityAt: new Date("2026-10-20T15:00:00Z") }),
        NOW
      )
    ).toBeNull();
  });

  it("never closes a converted or closed lead", () => {
    const old = new Date(NOW.getTime() - 60 * DAY);
    expect(staleLeadWhy(lead({ status: "CONVERTED", lastActivityAt: old }), NOW)).toBeNull();
    expect(staleLeadWhy(lead({ status: "CLOSED", lastActivityAt: old }), NOW)).toBeNull();
    expect(staleLeadWhy(lead({ status: "NEW", lastActivityAt: old }), NOW)).toBe("QUIET");
  });
});
