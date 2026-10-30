import { describe, expect, it } from "vitest";
import type { PayoutPosition } from "@/shared/money";
import { buildOwnerAnalytics, buildStatement } from "./owner-analytics";
import {
  charterStatus,
  ownerCharterStatus,
  ownerBoatTab,
  ownerBoatTabs,
  ownerPayState,
  payoutAmount,
  rateLength,
  tripLength,
  ownerDay,
  tripTimeRange,
} from "./owner-presentation";
import type { OwnerBoat, OwnerCharter } from "./owner.types";

const NOW = new Date("2026-07-01T16:00:00Z");
const PAST = new Date("2026-06-20T18:00:00Z");
const FUTURE = new Date("2026-07-20T18:00:00Z");

function position(p: Partial<PayoutPosition> & { owedCents: number }): PayoutPosition {
  const paid = p.paidCents ?? 0;
  const held = p.heldCents ?? 0;
  const pending = p.pendingCents ?? 0;
  return {
    owedCents: p.owedCents,
    paidCents: paid,
    heldCents: held,
    pendingCents: pending,
    unpaidCents: p.owedCents - paid,
    uncoveredCents: p.owedCents - paid - held - pending,
  };
}

describe("ownerCharterStatus", () => {
  it("shows booked, completed and cancelled trips, never requests, quotes or lost ones", () => {
    expect(ownerCharterStatus("RESERVED")).toBe("BOOKED");
    expect(ownerCharterStatus("CONFIRMED")).toBe("BOOKED");
    expect(ownerCharterStatus("COMPLETED")).toBe("COMPLETED");
    expect(ownerCharterStatus("CANCELLED")).toBe("CANCELLED");
    expect(ownerCharterStatus("REQUESTED")).toBeNull();
    expect(ownerCharterStatus("QUOTED")).toBeNull();
    expect(ownerCharterStatus("LOST")).toBeNull();
  });

  it("shows a request once the owner was asked or answered (PORTALS 4.1), and keeps it out of earnings", () => {
    const none = { askedAt: null, confirmedAt: null, declinedAt: null };
    expect(ownerCharterStatus("REQUESTED", none)).toBeNull();
    expect(ownerCharterStatus("REQUESTED", { ...none, askedAt: PAST })).toBe("REQUEST");
    expect(ownerCharterStatus("QUOTED", { ...none, confirmedAt: PAST })).toBe("REQUEST");
    expect(ownerCharterStatus("RESERVED", { ...none, askedAt: PAST })).toBe("BOOKED");
    const request = charter({
      status: "REQUEST",
      stage: "REQUESTED",
      startsAt: new Date("2099-01-01"),
    });
    expect(buildStatement([request])).toEqual([]);
  });
});

describe("ownerPayState", () => {
  const base = { hold: null, endsAt: PAST };

  it("waits for the team's decision after a cancellation or a dropped boat", () => {
    const p = position({ owedCents: 100_00 });
    expect(ownerPayState({ ...base, hold: "CANCELLED_AWAITING_DECISION", position: p }, NOW)).toBe(
      "DECIDING"
    );
    expect(ownerPayState({ ...base, hold: "DROPPED_AWAITING_DECISION", position: p }, NOW)).toBe(
      "DECIDING"
    );
  });

  it("tells a dispute from a refund before the trip", () => {
    const p = position({ owedCents: 100_00 });
    expect(ownerPayState({ ...base, hold: "DISPUTE_OPEN", position: p }, NOW)).toBe("DISPUTE");
    expect(ownerPayState({ ...base, hold: "REFUNDED_BEFORE_TRIP", position: p }, NOW)).toBe(
      "ON_HOLD"
    );
  });

  it("owes nothing without owner pay", () => {
    expect(ownerPayState({ ...base, position: null }, NOW)).toBe("NONE");
    expect(ownerPayState({ ...base, position: position({ owedCents: 0 }) }, NOW)).toBe("NONE");
  });

  it("is paid once the bank has it all", () => {
    const p = position({ owedCents: 100_00, paidCents: 100_00 });
    expect(ownerPayState({ ...base, position: p }, NOW)).toBe("PAID");
    expect(ownerPayState({ ...base, position: p, paidToYouCents: 100_00 }, NOW)).toBe("PAID");
  });

  it("says when the boat's previous owner was paid, not this one", () => {
    const p = position({ owedCents: 100_00, paidCents: 100_00 });
    expect(ownerPayState({ ...base, position: p, paidToYouCents: 0 }, NOW)).toBe(
      "PAID_TO_PREVIOUS"
    );
    expect(ownerPayState({ ...base, position: p, paidToYouCents: 60_00 }, NOW)).toBe(
      "PAID_TO_PREVIOUS"
    );
  });

  it("is booked while the trip is ahead, even with money held", () => {
    const p = position({ owedCents: 100_00, heldCents: 50_00 });
    expect(ownerPayState({ ...base, endsAt: FUTURE, position: p }, NOW)).toBe("BOOKED");
  });

  it("is held in Stripe, then sending to the bank, after the trip, else to be paid", () => {
    expect(
      ownerPayState({ ...base, position: position({ owedCents: 100_00, heldCents: 100_00 }) }, NOW)
    ).toBe("HELD");
    expect(
      ownerPayState(
        { ...base, position: position({ owedCents: 100_00, pendingCents: 40_00 }) },
        NOW
      )
    ).toBe("SENDING");
    expect(
      ownerPayState(
        {
          ...base,
          position: position({ owedCents: 100_00, heldCents: 60_00, pendingCents: 40_00 }),
        },
        NOW
      )
    ).toBe("HELD");
    expect(
      ownerPayState({ ...base, position: position({ owedCents: 100_00, paidCents: 30_00 }) }, NOW)
    ).toBe("TO_BE_PAID");
  });
});

function charter(over: Partial<OwnerCharter> = {}): OwnerCharter {
  return {
    id: "tb-1",
    tripRef: "KOS-1042",
    boatId: "boat-1",
    boatName: "Azimut 55",
    timezone: "America/New_York",
    stage: "RESERVED",
    status: "BOOKED",
    confirmed: false,
    startsAt: new Date("2026-07-04T14:00:00Z"),
    endsAt: new Date("2026-07-04T18:00:00Z"),
    guests: 8,
    occasion: null,
    payoutCents: 1_200_00,
    paidOutCents: 0,
    heldCents: 0,
    payState: "BOOKED",
    answer: {
      state: "YES",
      askedAt: null,
      dueAt: null,
      answeredAt: null,
      via: "AUTO",
      declineReason: null,
    },
    ...over,
  };
}

describe("charterStatus and payoutAmount", () => {
  it("says booked, confirmed, completed or cancelled", () => {
    expect(charterStatus(charter(), NOW).label).toBe("Booked");
    expect(charterStatus(charter({ confirmed: true }), NOW).label).toBe("Confirmed");
    expect(charterStatus(charter({ endsAt: PAST, startsAt: PAST }), NOW).label).toBe("Completed");
    expect(charterStatus(charter({ status: "CANCELLED" }), NOW).label).toBe("Cancelled");
  });

  it("words a request by the owner's answer", () => {
    const request = (state: OwnerCharter["answer"]["state"]) =>
      charterStatus(charter({ status: "REQUEST", answer: { ...charter().answer, state } }), NOW)
        .label;
    expect(request("WAITING")).toBe("Waiting on you");
    expect(request("LATE")).toBe("Answer late");
    expect(request("YES")).toBe("You said yes");
    expect(request("NO")).toBe("You said no");
  });

  it("shows no amount while the team decides, or for a manager", () => {
    expect(payoutAmount(charter({ payoutCents: null, payState: "DECIDING" }))).toBeNull();
    expect(payoutAmount(charter({ payState: "DECIDING" }))).toBeNull();
    expect(payoutAmount(charter({ payoutCents: null, payState: null }))).toBeNull();
    expect(payoutAmount(charter({ payState: "PAID" }))).toBe("$1,200");
  });
});

describe("the owner's boat page tabs (PORTALS 4.2)", () => {
  it("gives Rates and rules to the Owner role only", () => {
    expect(ownerBoatTabs("OWNER").map((t) => t.key)).toEqual(["calendar", "rates", "listing"]);
    expect(ownerBoatTabs("MANAGER").map((t) => t.key)).toEqual(["calendar", "listing"]);
  });

  it("opens the asked-for tab the viewer may see, else the calendar", () => {
    expect(ownerBoatTab("listing", "MANAGER")).toBe("listing");
    expect(ownerBoatTab("rates", "OWNER")).toBe("rates");
    expect(ownerBoatTab("rates", "MANAGER")).toBe("calendar");
    expect(ownerBoatTab(["listing"], "OWNER")).toBe("listing");
    expect(ownerBoatTab(undefined, "OWNER")).toBe("calendar");
    expect(ownerBoatTab("money", "OWNER")).toBe("calendar");
  });
});

describe("formats", () => {
  it("reads times on the boat's clock", () => {
    expect(tripTimeRange(charter())).toBe("10:00 AM–2:00 PM");
    expect(
      tripTimeRange(
        charter({
          startsAt: new Date("2026-07-04T14:00:00Z"),
          endsAt: new Date("2026-07-06T14:00:00Z"),
        })
      )
    ).toBe("Jul 4–Jul 6");
    expect(tripLength(charter())).toBe("4 hours");
    expect(ownerDay(new Date("2026-10-28T14:00:00Z"), "America/New_York", NOW)).toBe("Wed, Oct 28");
    expect(ownerDay(new Date("2027-01-09T14:00:00Z"), "America/New_York", NOW)).toBe(
      "Sat, Jan 9, 2027"
    );
    expect(rateLength({ unit: "DAY", quantity: 1 })).toBe("1 day");
    expect(rateLength({ unit: "HOUR", quantity: 6 })).toBe("6 hours");
  });
});

describe("buildOwnerAnalytics", () => {
  const boat: OwnerBoat = {
    id: "boat-1",
    name: "Azimut 55",
    category: "YACHT",
    active: true,
    managedBy: "KOS",
    listingStatus: "APPROVED",
    reviewNote: null,
    insuranceExpiry: null,
    photoCount: 6,
    mainImage: null,
    locationLabel: null,
    regionId: "miami",
    timezone: "America/New_York",
    capacity: 12,
    lengthFt: 55,
    make: null,
    model: null,
    yearBuilt: null,
  };

  it("counts a cancelled trip's kept share as earnings, but not as time on the water", () => {
    const cancelled = charter({
      id: "tb-2",
      stage: "CANCELLED",
      status: "CANCELLED",
      startsAt: new Date("2026-06-10T14:00:00Z"),
      endsAt: new Date("2026-06-10T18:00:00Z"),
      payoutCents: 300_00,
      paidOutCents: 0,
      payState: "TO_BE_PAID",
    });
    const sailed = charter({
      id: "tb-3",
      stage: "COMPLETED",
      status: "COMPLETED",
      startsAt: new Date("2026-06-12T14:00:00Z"),
      endsAt: new Date("2026-06-12T18:00:00Z"),
      payoutCents: 1_000_00,
      paidOutCents: 1_000_00,
      payState: "PAID",
    });
    const ahead = charter({ id: "tb-4" });
    const { kpis, byBoat } = buildOwnerAnalytics([cancelled, sailed, ahead], [boat], NOW);
    expect(kpis.earningsThisYearCents).toBe(300_00 + 1_000_00 + 1_200_00);
    expect(kpis.pendingPayoutCents).toBe(300_00);
    expect(kpis.bookedAheadCents).toBe(1_200_00);
    // Still coming: the kept share waiting for its payout, and the charter ahead.
    expect(kpis.comingToYouCents).toBe(300_00 + 1_200_00);
    expect(kpis.hoursThisYear).toBe(8);
    expect(byBoat[0].charters).toBe(2);
  });
});

describe("buildStatement", () => {
  it("groups paying charters by month, newest first, with each month's total", () => {
    const june = charter({
      id: "tb-1",
      status: "COMPLETED",
      startsAt: new Date("2026-06-12T14:00:00Z"),
      endsAt: new Date("2026-06-12T18:00:00Z"),
      payoutCents: 1_000_00,
      payState: "PAID",
    });
    const juneCancelled = charter({
      id: "tb-2",
      status: "CANCELLED",
      startsAt: new Date("2026-06-20T14:00:00Z"),
      endsAt: new Date("2026-06-20T18:00:00Z"),
      payoutCents: 250_00,
      payState: "TO_BE_PAID",
    });
    const cancelledNothing = charter({
      id: "tb-3",
      status: "CANCELLED",
      payoutCents: 0,
      payState: "NONE",
    });
    const july = charter({ id: "tb-4" });
    const months = buildStatement([june, cancelledNothing, july, juneCancelled]);
    expect(months.map((m) => m.key)).toEqual(["2026-07", "2026-06"]);
    expect(months[1].rows.map((c) => c.id)).toEqual(["tb-2", "tb-1"]);
    expect(months[1].totalCents).toBe(1_250_00);
    expect(months[0].totalCents).toBe(1_200_00);
  });
});
