import { formatInTimeZone } from "date-fns-tz";
import { describe, expect, it } from "vitest";
import {
  lastLocalDay,
  nextPayoutRun,
  payoutDay,
  payoutDue,
  payoutRunAt,
  PAYOUT_RUN_HOUR_UTC,
} from "./payout-date";

const MIAMI = "America/New_York";
const CONNECTICUT = "America/New_York";
const CHICAGO = "America/Chicago";
const MINUTE_MS = 60_000;

const at = (iso: string) => new Date(iso);
/** The run's local wall clock, as the team would read it: "Sun Nov 8, 10:00 AM EST". */
const local = (d: Date, zone: string) => formatInTimeZone(d, zone, "EEE MMM d, h:mm a zzz");

/** What the code did before (24 hours after the end, then the next 15:00 UTC run). */
function oldPayoutDate(tripEnd: Date): Date {
  const run = new Date(tripEnd.getTime() + 24 * 3_600_000);
  run.setUTCHours(PAYOUT_RUN_HOUR_UTC, 0, 0, 0);
  if (run.getTime() < tripEnd.getTime() + 24 * 3_600_000) run.setUTCDate(run.getUTCDate() + 1);
  return run;
}

describe("payoutRunAt", () => {
  it("pays KOS-1042 (Sat Nov 7, 10:00 AM–2:00 PM EST, Miami) on Sunday, not Monday", () => {
    const ends = at("2026-11-07T19:00:00Z");
    expect(payoutDay(ends, MIAMI)).toBe("2026-11-08");
    expect(payoutRunAt(ends, MIAMI)).toEqual(at("2026-11-08T15:00:00Z"));
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Sun Nov 8, 10:00 AM EST");
    expect(local(oldPayoutDate(ends), MIAMI)).toBe("Mon Nov 9, 10:00 AM EST");
  });

  it("runs at 11:00 AM in Miami while daylight time is on", () => {
    // Sat Jul 11, 1:00–5:00 PM EDT.
    const ends = at("2026-07-11T21:00:00Z");
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Sun Jul 12, 11:00 AM EDT");
  });

  it("follows the clocks back (Sun Nov 1, 2026)", () => {
    // Sat Oct 31, 7:00–11:00 PM EDT: already Nov 1 in UTC, still Oct 31 in Miami.
    const ends = at("2026-11-01T03:00:00Z");
    expect(lastLocalDay(ends, MIAMI)).toBe("2026-10-31");
    expect(payoutRunAt(ends, MIAMI)).toEqual(at("2026-11-01T15:00:00Z"));
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Sun Nov 1, 10:00 AM EST");
    expect(local(oldPayoutDate(ends), MIAMI)).toBe("Mon Nov 2, 10:00 AM EST");
  });

  it("follows the clocks forward (Sun Mar 8, 2026)", () => {
    // Sat Mar 7, 4:00–8:00 PM EST.
    const ends = at("2026-03-08T01:00:00Z");
    expect(payoutDay(ends, MIAMI)).toBe("2026-03-08");
    expect(payoutRunAt(ends, MIAMI)).toEqual(at("2026-03-08T15:00:00Z"));
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Sun Mar 8, 11:00 AM EDT");
  });

  it("counts a trip that ends after midnight as ending on the later day", () => {
    // Sat Nov 7, 9:00 PM to Sun Nov 8, 12:30 AM EST: it ends on Sunday, so Monday.
    const ends = at("2026-11-08T05:30:00Z");
    expect(lastLocalDay(ends, MIAMI)).toBe("2026-11-08");
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Mon Nov 9, 10:00 AM EST");
  });

  it("counts a trip that ends at midnight exactly as ending the day before", () => {
    // Sat Nov 7, 8:00 PM to 12:00 AM EST.
    const ends = at("2026-11-08T05:00:00Z");
    expect(lastLocalDay(ends, MIAMI)).toBe("2026-11-07");
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Sun Nov 8, 10:00 AM EST");
  });

  it("pays a multi-day trip the day after its last day", () => {
    // Fri Nov 6, 10:00 AM to Sun Nov 8, 4:00 PM EST.
    const ends = at("2026-11-08T21:00:00Z");
    expect(payoutDay(ends, MIAMI)).toBe("2026-11-09");
    expect(local(payoutRunAt(ends, MIAMI), MIAMI)).toBe("Mon Nov 9, 10:00 AM EST");
  });

  it("uses Chicago's own date and clock", () => {
    // Sat Nov 7, 7:30–11:30 PM CST: Sunday in New York and in UTC, Saturday in Chicago.
    const ends = at("2026-11-08T05:30:00Z");
    expect(lastLocalDay(ends, CHICAGO)).toBe("2026-11-07");
    expect(local(payoutRunAt(ends, CHICAGO), CHICAGO)).toBe("Sun Nov 8, 9:00 AM CST");
    // The same moment in Miami ended after midnight: Monday there.
    expect(payoutDay(ends, MIAMI)).toBe("2026-11-09");
    // In summer, 10:00 AM CDT.
    const july = at("2026-07-11T22:00:00Z"); // Sat Jul 11, 1:00–5:00 PM CDT
    expect(local(payoutRunAt(july, CHICAGO), CHICAGO)).toBe("Sun Jul 12, 10:00 AM CDT");
  });

  it("pays Connecticut on New York's clock", () => {
    // Sat Aug 15, noon–4:00 PM EDT.
    const ends = at("2026-08-15T20:00:00Z");
    expect(local(payoutRunAt(ends, CONNECTICUT), CONNECTICUT)).toBe("Sun Aug 16, 11:00 AM EDT");
  });
});

describe("payoutDue", () => {
  const ends = at("2026-11-07T19:00:00Z"); // KOS-1042, Miami

  it("is due from the start of the local day after the trip", () => {
    expect(payoutDue(ends, MIAMI, at("2026-11-07T23:59:00Z"))).toBe(false); // 6:59 PM Sat
    expect(payoutDue(ends, MIAMI, at("2026-11-08T04:59:59Z"))).toBe(false); // 11:59 PM Sat
    expect(payoutDue(ends, MIAMI, at("2026-11-08T05:00:00Z"))).toBe(true); // midnight Sun
  });

  it("is due on Sunday's run, where the old 24-hour cutoff waited for Monday's", () => {
    const sundayRun = at("2026-11-08T15:00:00Z");
    expect(payoutDue(ends, MIAMI, sundayRun)).toBe(true);
    expect(ends.getTime() <= sundayRun.getTime() - 24 * 3_600_000).toBe(false);
  });

  it("stays due on later runs, and on a run that starts a moment early", () => {
    expect(payoutDue(ends, MIAMI, at("2026-11-08T14:59:59Z"))).toBe(true);
    expect(payoutDue(ends, MIAMI, at("2026-11-12T15:00:00Z"))).toBe(true);
  });

  it("is never due on the trip's own day, however late the trip ends", () => {
    const late = at("2026-11-08T04:30:00Z"); // 11:30 PM EST Sat
    expect(payoutDue(late, MIAMI, at("2026-11-08T04:45:00Z"))).toBe(false);
    expect(payoutDue(late, MIAMI, at("2026-11-08T15:00:00Z"))).toBe(true);
  });

  it("agrees with payoutRunAt in every region", () => {
    for (const [zone, ends] of [
      [MIAMI, at("2026-11-01T03:00:00Z")],
      [MIAMI, at("2026-03-08T01:00:00Z")],
      [CHICAGO, at("2026-11-08T05:30:00Z")],
      [CONNECTICUT, at("2026-08-15T20:00:00Z")],
    ] as const) {
      const run = payoutRunAt(ends, zone);
      expect(payoutDue(ends, zone, run)).toBe(true);
      expect(payoutDue(ends, zone, new Date(run.getTime() - 24 * 60 * MINUTE_MS))).toBe(false);
    }
  });
});

describe("nextPayoutRun", () => {
  it("is today's run until it starts, then tomorrow's", () => {
    expect(nextPayoutRun(at("2026-11-08T09:00:00Z"))).toEqual(at("2026-11-08T15:00:00Z"));
    expect(nextPayoutRun(at("2026-11-08T15:00:00Z"))).toEqual(at("2026-11-08T15:00:00Z"));
    expect(nextPayoutRun(at("2026-11-08T15:00:01Z"))).toEqual(at("2026-11-09T15:00:00Z"));
    expect(nextPayoutRun(at("2026-12-31T20:00:00Z"))).toEqual(at("2027-01-01T15:00:00Z"));
  });
});
