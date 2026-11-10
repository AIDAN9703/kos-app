import { describe, expect, it } from "vitest";
import type { OwnerPayState } from "@/features/owner-dashboard/owner.types";
import {
  adminPayoutWords,
  inSentence,
  lastPayoutStatus,
  payoutDayLabel,
  payoutLineWords,
  type PayoutRowFact,
} from "./admin-payout-words";

// KOS-1042: Sat Nov 7, 10:00 AM–2:00 PM EST in Miami; the run pays it Sun Nov 8 (PORTALS 8.6, 8.7).
const TZ = "America/New_York";
const ENDS = new Date("2026-11-07T19:00:00Z");
// Read the morning after, in 2026.
const NOW = new Date("2026-11-08T12:00:00Z");

const words = (payState: OwnerPayState, o: Partial<Parameters<typeof adminPayoutWords>[0]> = {}) =>
  adminPayoutWords({
    payState,
    autoPaid: true,
    released: true,
    payoutOn: "2026-11-08",
    paidOn: null,
    lastStatus: null,
    now: NOW,
    ...o,
  });

describe("adminPayoutWords (PORTALS 8.7, admin column)", () => {
  it("says the pay is set before the trip, with the day a Zelle is due", () => {
    // Direct deposit is released after the trip (B37): no day yet.
    expect(words("BOOKED", { released: false, payoutOn: null })?.text).toBe("Owner pay set");
    expect(words("BOOKED", { autoPaid: false })?.text).toBe("Owner pay set · Zelle due Sun, Nov 8");
    expect(words("BOOKED", { payoutOn: null })?.text).toBe("Owner pay set");
  });

  it("says direct deposit waits for a super admin's Release after the trip (B37)", () => {
    expect(words("TO_BE_PAID", { released: false, payoutOn: null })).toEqual({
      key: "TO_RELEASE",
      text: "To release",
      tone: "warning",
    });
    expect(words("HELD", { released: false, payoutOn: null })?.text).toBe(
      "Held in their Stripe · to release"
    );
    // A Zelle is released by Mark sent: it's due whatever the flag says.
    expect(words("TO_BE_PAID", { autoPaid: false, released: false })?.text).toBe(
      "Zelle due Sun, Nov 8"
    );
  });

  it("says where it is after the trip", () => {
    expect(words("HELD")).toEqual({ key: "HELD", text: "Held in their Stripe · releases Sun, Nov 8", tone: "info" });
    expect(words("TO_BE_PAID", { autoPaid: false })).toEqual({
      key: "ZELLE_DUE",
      text: "Zelle due Sun, Nov 8",
      tone: "warning",
    });
    expect(words("TO_BE_PAID")?.text).toBe("Releases Sun, Nov 8");
    expect(words("SENDING")?.text).toBe("Payout in flight");
    expect(words("PAID", { paidOn: "2026-11-09" })?.text).toBe("Paid Nov 9");
    expect(words("PAID_TO_PREVIOUS")?.text).toBe("Paid to the previous owner");
  });

  it("asks for a decision after a cancel, a dropped boat or a refund, and holds for a dispute", () => {
    expect(words("DECIDING")).toMatchObject({ key: "DECIDE", text: "Decide owner pay" });
    expect(words("ON_HOLD")).toMatchObject({ key: "DECIDE", text: "Decide owner pay" });
    expect(words("DISPUTE")?.text).toBe("Held: dispute");
  });

  it("says a failed or reversed payout while nothing else is on its way", () => {
    expect(words("TO_BE_PAID", { lastStatus: "FAILED" })).toMatchObject({ key: "FAILED", tone: "destructive" });
    expect(words("NONE", { lastStatus: "REVERSED" })?.text).toBe("Reversed");
    // Sent again since: the new payout speaks.
    expect(words("SENDING", { lastStatus: "FAILED" })?.text).toBe("Payout in flight");
  });

  it("says nothing when nothing is owed", () => {
    expect(words("NONE")).toBeNull();
  });

  it("names the year of a day in another year", () => {
    expect(words("TO_BE_PAID", { payoutOn: "2027-01-01" })?.text).toBe("Releases Fri, Jan 1, 2027");
    expect(words("PAID", { paidOn: "2025-12-19" })?.text).toBe("Paid Dec 19, 2025");
  });
});

describe("payoutDayLabel", () => {
  it("says the day as the trip pages do, the year only when it isn't this year", () => {
    expect(payoutDayLabel("2026-11-08", NOW)).toBe("Sun, Nov 8");
    expect(payoutDayLabel("2026-11-09", NOW, "MMM d")).toBe("Nov 9");
    expect(payoutDayLabel("2027-01-01", NOW)).toBe("Fri, Jan 1, 2027");
  });

  it("decides this year on the team's clock, not the server's", () => {
    // 9:00 PM Dec 31 in Miami is already Jan 1 in UTC: still 2026 for the team.
    const newYearsEve = new Date("2027-01-01T02:00:00Z");
    expect(payoutDayLabel("2026-12-31", newYearsEve)).toBe("Thu, Dec 31");
    expect(payoutDayLabel("2027-01-01", newYearsEve)).toBe("Fri, Jan 1, 2027");
  });
});

describe("inSentence", () => {
  it("lowers the first letter, but not Zelle's", () => {
    expect(inSentence("Held in their Stripe")).toBe("held in their Stripe");
    expect(inSentence("Zelle due Sun, Nov 8")).toBe("Zelle due Sun, Nov 8");
  });
});

const row = (r: Partial<PayoutRowFact>): PayoutRowFact => ({
  amountCents: 240_000,
  reversedCents: 0,
  status: "PAID",
  paidAt: null,
  createdAt: new Date("2026-11-08T15:00:00Z"),
  ...r,
});

describe("lastPayoutStatus", () => {
  it("is the newest row's, corrections left out", () => {
    expect(lastPayoutStatus([])).toBeNull();
    expect(
      lastPayoutStatus([
        row({ status: "FAILED", createdAt: new Date("2026-11-08T15:00:00Z") }),
        row({ status: "PENDING", createdAt: new Date("2026-11-09T15:00:00Z") }),
        row({ status: "PAID", createdAt: new Date("2026-11-10T15:00:00Z"), isCorrection: true }),
      ])
    ).toBe("PENDING");
  });
});

describe("payoutLineWords", () => {
  const position = (p: Partial<{ owed: number; paid: number; held: number; pending: number }>) => {
    const owed = p.owed ?? 240_000;
    const paid = p.paid ?? 0;
    const held = p.held ?? 0;
    const pending = p.pending ?? 0;
    return {
      owedCents: owed,
      paidCents: paid,
      heldCents: held,
      pendingCents: pending,
      unpaidCents: owed - paid,
      uncoveredCents: owed - paid - held - pending,
    };
  };
  const line = (o: Partial<Parameters<typeof payoutLineWords>[0]> = {}) => ({
    hold: null,
    position: position({}),
    endsAt: ENDS,
    timezone: TZ,
    autoPaid: false,
    releasedAt: null,
    ...o,
  });
  const after = new Date("2026-11-08T12:00:00Z");

  it("says Zelle due the day after the trip for an owner paid by Zelle", () => {
    expect(payoutLineWords(line(), [], after)?.text).toBe("Zelle due Sun, Nov 8");
  });

  it("says held with the run's day for direct deposit once it's released", () => {
    const held = line({ autoPaid: true, position: position({ held: 120_000 }), releasedAt: ENDS });
    expect(payoutLineWords(held, [], new Date("2026-11-08T06:00:00Z"))?.text).toBe(
      "Held in their Stripe · releases Sun, Nov 8"
    );
    expect(payoutLineWords({ ...held, releasedAt: null }, [], after)?.text).toBe(
      "Held in their Stripe · to release"
    );
    expect(payoutLineWords(line({ autoPaid: true }), [], after)?.text).toBe("To release");
  });

  it("says paid on the last payout's day, and paid to the previous owner when it went to them", () => {
    const paid = line({ position: position({ paid: 240_000 }) });
    const rows = [row({ status: "PAID", paidAt: new Date("2026-11-09T15:00:00Z") })];
    expect(payoutLineWords(paid, rows, after)?.text).toBe("Paid Nov 9");
    expect(payoutLineWords(paid, rows, after, 0)?.text).toBe("Paid to the previous owner");
  });

  it("asks for a decision when a cancel holds it", () => {
    expect(payoutLineWords(line({ hold: "CANCELLED_AWAITING_DECISION" }), [], after)?.key).toBe("DECIDE");
  });

  it("says the payout failed when the last one came back", () => {
    const rows = [row({ status: "FAILED" })];
    expect(payoutLineWords(line({ autoPaid: true }), rows, after)?.text).toBe("Payout failed");
  });
});
