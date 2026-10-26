import { formatInTimeZone } from "date-fns-tz";
import { describe, expect, it } from "vitest";
import { autoPayoutDate } from "./owner-accounts.constants";

const MIAMI = "America/New_York";
const CHICAGO = "America/Chicago";
const at = (iso: string) => new Date(iso);
/** As the screens print it, in the trip's zone. */
const shown = (d: Date, zone: string) => formatInTimeZone(d, zone, "EEE, MMM d");

describe("autoPayoutDate", () => {
  // KOS-1042: Sat Nov 7, 10:00 AM–2:00 PM EST in Miami (PORTALS 8.1).
  const ends = at("2026-11-07T19:00:00Z");

  it("is the first run on the local day after the trip", () => {
    const booked = at("2026-10-19T14:00:00Z");
    expect(autoPayoutDate(ends, MIAMI, booked)).toEqual(at("2026-11-08T15:00:00Z"));
    expect(shown(autoPayoutDate(ends, MIAMI, booked), MIAMI)).toBe("Sun, Nov 8");
  });

  it("is still that run on the payout day, until it starts", () => {
    expect(autoPayoutDate(ends, MIAMI, at("2026-11-08T14:00:00Z"))).toEqual(
      at("2026-11-08T15:00:00Z")
    );
  });

  it("is never in the past: once that run has gone, the next one", () => {
    expect(autoPayoutDate(ends, MIAMI, at("2026-11-08T15:30:00Z"))).toEqual(
      at("2026-11-09T15:00:00Z")
    );
    expect(autoPayoutDate(ends, MIAMI, at("2026-11-20T18:00:00Z"))).toEqual(
      at("2026-11-21T15:00:00Z")
    );
  });

  it("reads the trip's own zone", () => {
    // 11:30 PM Saturday in Chicago is already Sunday in Miami.
    const late = at("2026-11-08T05:30:00Z");
    const before = at("2026-11-01T12:00:00Z");
    expect(shown(autoPayoutDate(late, CHICAGO, before), CHICAGO)).toBe("Sun, Nov 8");
    expect(shown(autoPayoutDate(late, MIAMI, before), MIAMI)).toBe("Mon, Nov 9");
  });
});
