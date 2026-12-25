import { describe, expect, it } from "vitest";
import {
  balanceNotice,
  inLocalMonth,
  insuranceWindow,
  monthSearchRange,
  notConfirmedStill,
  statementMonth,
  thankYouStill,
  tripDetailsStill,
} from "./windows";

const NY = "America/New_York";
const at = (iso: string) => new Date(iso);

describe("notConfirmedStill", () => {
  const start = at("2026-10-23T14:00:00Z");
  const key = "team:not_confirmed:t1:2026-10-23T14:00:00.000Z";
  const base = { tripId: "t1", dueKey: key, stage: "RESERVED" as const, firstStartAt: start };

  it("alerts for a trip still Reserved at the start the read keyed", () => {
    expect(notConfirmedStill(base)).toBe(true);
  });

  it("not once it's confirmed or closed, rescheduled, or has no boat left", () => {
    for (const stage of ["CONFIRMED", "QUOTED", "COMPLETED", "CANCELLED"] as const) {
      expect(notConfirmedStill({ ...base, stage })).toBe(false);
    }
    expect(notConfirmedStill({ ...base, firstStartAt: at("2026-10-23T15:00:00Z") })).toBe(false);
    expect(notConfirmedStill({ ...base, firstStartAt: null })).toBe(false);
    expect(notConfirmedStill({ ...base, dueKey: "something:else" })).toBe(false);
  });
});

describe("tripDetailsStill", () => {
  const boat = { id: "tb1", startsAt: at("2026-10-24T14:00:00Z"), removedAt: null };
  const base = {
    dueKey: "trip_details:tb1:2026-10-24T14:00:00.000Z",
    stage: "RESERVED" as const,
    boat,
  };

  it("sends for a boat still on a Reserved or Confirmed trip, at the keyed start", () => {
    expect(tripDetailsStill(base)).toBe(true);
    expect(tripDetailsStill({ ...base, stage: "CONFIRMED" })).toBe(true);
  });

  it("not for a dropped boat, a rescheduled one, or a trip no longer booked", () => {
    expect(
      tripDetailsStill({ ...base, boat: { ...boat, removedAt: at("2026-10-20T00:00:00Z") } })
    ).toBe(false);
    expect(
      tripDetailsStill({ ...base, boat: { ...boat, startsAt: at("2026-10-25T14:00:00Z") } })
    ).toBe(false);
    expect(tripDetailsStill({ ...base, boat: { ...boat, id: "tb2" } })).toBe(false);
    for (const stage of ["QUOTED", "REQUESTED", "COMPLETED", "LOST", "CANCELLED"] as const) {
      expect(tripDetailsStill({ ...base, stage })).toBe(false);
    }
  });
});

describe("balanceNotice", () => {
  const base = {
    tripId: "t1",
    stage: "RESERVED" as const,
    payLater: false,
    dueDate: "2026-11-10",
    balanceCents: 50_000,
    clearingCents: 0,
  };

  it("reads the message from the read's key: reminder, due or the overdue alert", () => {
    expect(balanceNotice({ ...base, dueKey: "balance_reminder:t1:2026-11-10" })).toEqual({
      kind: "reminder",
      dueDate: "2026-11-10",
    });
    expect(balanceNotice({ ...base, dueKey: "balance_due:t1:2026-11-10" })).toEqual({
      kind: "due",
      dueDate: "2026-11-10",
    });
    expect(balanceNotice({ ...base, dueKey: "team:overdue:t1:2026-11-10" })).toEqual({
      kind: "overdue",
      dueDate: "2026-11-10",
    });
    expect(
      balanceNotice({ ...base, stage: "COMPLETED", dueKey: "balance_due:t1:2026-11-10" })
    ).toEqual({ kind: "due", dueDate: "2026-11-10" });
  });

  it("says nothing once the due date moved, or for a key it doesn't know", () => {
    expect(
      balanceNotice({ ...base, dueDate: "2026-11-12", dueKey: "balance_due:t1:2026-11-10" })
    ).toBeNull();
    expect(balanceNotice({ ...base, dueKey: "balance_due:t2:2026-11-10" })).toBeNull();
    expect(balanceNotice({ ...base, dueKey: "2026-11-10" })).toBeNull();
  });

  it("says nothing when nothing is owed, on pay later, before booking or with no due date", () => {
    const dueKey = "balance_due:t1:2026-11-10";
    expect(balanceNotice({ ...base, dueKey, balanceCents: 0 })).toBeNull();
    expect(balanceNotice({ ...base, dueKey, payLater: true })).toBeNull();
    expect(balanceNotice({ ...base, dueKey, dueDate: null })).toBeNull();
    for (const stage of ["REQUESTED", "QUOTED", "LOST", "CANCELLED"] as const) {
      expect(balanceNotice({ ...base, dueKey, stage })).toBeNull();
    }
  });

  it("leaves alone a balance that a bank debit still clearing covers", () => {
    const dueKey = "team:overdue:t1:2026-11-10";
    expect(balanceNotice({ ...base, dueKey, clearingCents: 50_000 })).toBeNull();
    expect(balanceNotice({ ...base, dueKey, clearingCents: 60_000 })).toBeNull();
    // Part of it clearing: the rest is still owed.
    expect(balanceNotice({ ...base, dueKey, clearingCents: 20_000 })).toEqual({
      kind: "overdue",
      dueDate: "2026-11-10",
    });
  });
});

describe("thankYouStill", () => {
  const base = { tripId: "t1", dueKey: "thank_you:t1", stage: "COMPLETED" as const, noShow: false };

  it("thanks a Completed trip under its own key", () => {
    expect(thankYouStill(base)).toBe(true);
  });

  it("never for no-shows, other stages or another trip's key", () => {
    expect(thankYouStill({ ...base, noShow: true })).toBe(false);
    expect(thankYouStill({ ...base, stage: "CANCELLED" })).toBe(false);
    expect(thankYouStill({ ...base, dueKey: "thank_you:t2" })).toBe(false);
  });
});

describe("insuranceWindow", () => {
  it("runs from now to 30 days ahead", () => {
    const now = at("2026-10-22T13:00:00Z");
    expect(insuranceWindow(now)).toEqual({ after: now, until: at("2026-11-21T13:00:00Z") });
  });
});

describe("statement months", () => {
  const zones = ["America/Chicago", "America/New_York", "Europe/Athens"];

  it("covers last month on the 1st, once it's over in every region", () => {
    expect(statementMonth(at("2026-11-01T13:00:00Z"), zones)).toBe("2026-10");
    expect(statementMonth(at("2027-01-01T13:00:00Z"), zones)).toBe("2026-12");
    // 03:00Z: still Oct 31 in Chicago and New York.
    expect(statementMonth(at("2026-11-01T03:00:00Z"), zones)).toBeNull();
    // The minute Chicago, the last of them, reaches Nov 1 (midnight CDT is 05:00Z).
    expect(statementMonth(at("2026-11-01T04:59:59Z"), zones)).toBeNull();
    expect(statementMonth(at("2026-11-01T05:00:00Z"), zones)).toBe("2026-10");
    // 23:00Z: already Nov 2 in Athens.
    expect(statementMonth(at("2026-11-01T23:00:00Z"), zones)).toBe("2026-10");
  });

  it("still covers last month on the 2nd and 3rd, to make up a missed run", () => {
    expect(statementMonth(at("2026-11-02T13:00:00Z"), zones)).toBe("2026-10");
    expect(statementMonth(at("2026-11-03T13:00:00Z"), zones)).toBe("2026-10");
    expect(statementMonth(at("2027-01-03T13:00:00Z"), zones)).toBe("2026-12");
    // 23:00Z on the 3rd: already the 4th in Athens, still the 3rd in New York.
    expect(statementMonth(at("2026-11-03T23:00:00Z"), zones)).toBe("2026-10");
    expect(statementMonth(at("2026-11-04T13:00:00Z"), zones)).toBeNull();
    expect(statementMonth(at("2026-10-31T13:00:00Z"), zones)).toBeNull();
  });

  it("goes out on the 1st at 13:00Z wherever the regions are, and names one month on days 1 to 3", () => {
    const world = [
      [...zones, "Pacific/Auckland"],
      [...zones, "Australia/Sydney"],
      ["Pacific/Honolulu", "Pacific/Kiritimati"],
    ];
    for (const list of world) {
      for (const day of ["01", "02", "03"]) {
        expect(statementMonth(at(`2027-02-${day}T13:00:00Z`), list)).toBe("2027-01");
        expect(statementMonth(at(`2027-01-${day}T13:00:00Z`), list)).toBe("2026-12");
      }
      expect(statementMonth(at("2027-02-04T13:00:00Z"), list)).toBeNull();
      // The last day: Auckland, Sydney and Kiritimati are already in the new month, the rest aren't.
      expect(statementMonth(at("2027-01-31T13:00:00Z"), list)).toBeNull();
    }
  });

  it("falls back to UTC with no regions", () => {
    expect(statementMonth(at("2026-11-01T00:30:00Z"), [])).toBe("2026-10");
  });

  it("finds rows by the region-local month", () => {
    expect(monthSearchRange("2026-10")).toEqual({
      from: at("2026-09-30T00:00:00Z"),
      to: at("2026-11-02T00:00:00Z"),
    });
    expect(monthSearchRange("2026-12").to).toEqual(at("2027-01-02T00:00:00Z"));
    // 02:00Z on Nov 1 is still Oct 31 in New York, already Nov 1 in Athens.
    expect(inLocalMonth(at("2026-11-01T02:00:00Z"), NY, "2026-10")).toBe(true);
    expect(inLocalMonth(at("2026-11-01T02:00:00Z"), "Europe/Athens", "2026-10")).toBe(false);
  });
});
