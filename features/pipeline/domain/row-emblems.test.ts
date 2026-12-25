import { describe, expect, it } from "vitest";
import {
  captainEmblem,
  ownerEmblem,
  paymentEmblem,
  tripEmblems,
  type EmblemBoat,
  type EmblemMoney,
} from "./row-emblems";

/** Thu Nov 5, 2026, 10:00 AM in Miami. */
const now = new Date("2026-11-05T15:00:00Z");
const HOUR = 3_600_000;

const money = (over: Partial<EmblemMoney> = {}): EmblemMoney => ({
  totalCents: 103_990,
  paidCents: 0,
  refundedCents: 0,
  balanceCents: 103_990,
  clearingCents: 0,
  status: "UNPAID",
  overdue: false,
  disputed: false,
  ...over,
});

function boat(over: Partial<EmblemBoat> = {}): EmblemBoat {
  return {
    tripBoatId: "tb-1",
    boatName: "Kismet",
    // Sat Nov 14, 10:00 AM.
    startsAt: new Date("2026-11-14T15:00:00Z"),
    ownerName: "Bayview Marine LLC",
    ownerIsHouse: false,
    ownerOk: true,
    hasCaptain: true,
    captainClash: false,
    captainName: "Aaron Weltz",
    ownerPayMissing: false,
    askedAt: null,
    dueAt: null,
    declinedAt: null,
    declineReason: null,
    dateTakenAt: null,
    ...over,
  };
}

describe("paymentEmblem", () => {
  it("green paid, yellow deposit or part with what's still owed, red slashed unpaid", () => {
    expect(
      paymentEmblem("CONFIRMED", money({ paidCents: 103_990, balanceCents: 0, status: "PAID" }))
    ).toEqual({
      kind: "payment",
      icon: "dollar",
      tone: "green",
      slash: false,
      label: "Paid in full",
    });
    const deposit = money({ paidCents: 52_000, balanceCents: 51_995, status: "DEPOSIT_PAID" });
    expect(paymentEmblem("RESERVED", deposit)).toMatchObject({
      tone: "yellow",
      label: "Deposit paid, $519.95 still owed",
    });
    expect(paymentEmblem("RESERVED", { ...deposit, overdue: true })).toMatchObject({
      label: "Deposit paid, $519.95 overdue",
    });
    expect(paymentEmblem("RESERVED", { ...deposit, status: "PARTLY_PAID" })).toMatchObject({
      tone: "yellow",
      label: "Part paid, $519.95 still owed",
    });
    expect(paymentEmblem("QUOTED", money())).toEqual({
      kind: "payment",
      icon: "dollar",
      tone: "red",
      slash: true,
      label: "Not paid yet",
    });
  });

  it("a sky clock while a payment clears, orange once money went back or is disputed", () => {
    expect(paymentEmblem("QUOTED", money({ clearingCents: 52_000 }))).toMatchObject({
      icon: "clock",
      tone: "sky",
      label: "Payment clearing, $520.00",
    });
    expect(
      paymentEmblem(
        "CANCELLED",
        money({ refundedCents: 52_000, status: "REFUNDED", balanceCents: 0 })
      )
    ).toMatchObject({
      icon: "refund",
      tone: "orange",
      label: "Refunded",
    });
    expect(
      paymentEmblem(
        "CONFIRMED",
        money({ paidCents: 50_000, refundedCents: 2_000, status: "PARTLY_REFUNDED" })
      )
    ).toMatchObject({
      tone: "orange",
      label: "Refunded $20.00",
    });
    expect(
      paymentEmblem("CONFIRMED", money({ paidCents: 105_000, status: "OVERPAID", balanceCents: 0 }))
    ).toMatchObject({
      tone: "orange",
      label: "Paid $10.10 more than the total",
    });
    expect(
      paymentEmblem("CONFIRMED", money({ disputed: true, paidCents: 103_990, status: "PAID" }))
    ).toMatchObject({
      icon: "alert",
      tone: "orange",
      label: "Payment disputed",
    });
  });

  it("nothing before a price, nor on a closed trip no money moved on; a closed trip says what it kept", () => {
    expect(paymentEmblem("REQUESTED", money({ totalCents: 0, balanceCents: 0 }))).toBeNull();
    expect(paymentEmblem("LOST", money({ balanceCents: 0 }))).toBeNull();
    expect(
      paymentEmblem(
        "CANCELLED",
        money({ paidCents: 52_000, balanceCents: 0, status: "DEPOSIT_PAID" })
      )
    ).toMatchObject({ tone: "yellow", label: "Paid $520.00" });
  });
});

describe("captainEmblem", () => {
  it("green with the name, yellow while one is needed, red inside 48 hours; only on booked trips", () => {
    expect(captainEmblem("CONFIRMED", [boat()], now)).toEqual({
      kind: "captain",
      icon: "anchor",
      tone: "green",
      slash: false,
      label: "Captain: Aaron Weltz",
    });
    expect(
      captainEmblem("RESERVED", [boat({ hasCaptain: false, captainName: null })], now)
    ).toMatchObject({
      tone: "yellow",
      label: "No captain yet",
    });
    const soon = boat({
      hasCaptain: false,
      captainName: null,
      startsAt: new Date(now.getTime() + 47 * HOUR),
    });
    expect(captainEmblem("CONFIRMED", [soon], now)).toMatchObject({
      tone: "red",
      label: "No captain yet, the trip starts within 48 hours",
    });
    expect(captainEmblem("QUOTED", [boat()], now)).toBeNull();
    expect(captainEmblem("COMPLETED", [boat()], now)).toBeNull();
    expect(captainEmblem("CONFIRMED", [], now)).toBeNull();
  });

  it("names the boats still missing one on a trip with more than one, and every captain once they're set", () => {
    const two = [
      boat(),
      boat({ tripBoatId: "tb-2", boatName: "Lady Grey", hasCaptain: false, captainName: null }),
    ];
    expect(captainEmblem("CONFIRMED", two, now)).toMatchObject({
      label: "No captain yet on Lady Grey",
    });
    const both = [
      boat(),
      boat({ tripBoatId: "tb-2", boatName: "Lady Grey", captainName: "Jo Ruiz" }),
    ];
    expect(captainEmblem("CONFIRMED", both, now)).toMatchObject({
      label: "Captains: Aaron Weltz, Jo Ruiz",
    });
    // A boat that already sailed with nobody on record says nothing.
    const sailed = boat({
      hasCaptain: false,
      captainName: null,
      startsAt: new Date(now.getTime() - HOUR),
    });
    expect(captainEmblem("CONFIRMED", [sailed], now)).toBeNull();
  });
});

describe("ownerEmblem (ask-first boats)", () => {
  it("pink while waited on, green once they said yes, red after a no or a date taken", () => {
    const asked = boat({
      ownerOk: false,
      askedAt: new Date(now.getTime() - HOUR),
      dueAt: new Date(now.getTime() + 18 * HOUR),
    });
    expect(ownerEmblem("REQUESTED", [asked], now, 48)).toEqual({
      kind: "owner",
      icon: "owner-wait",
      tone: "pink",
      slash: false,
      label: "Waiting on Bayview to say yes",
    });
    expect(ownerEmblem("QUOTED", [boat()], now, 48)).toMatchObject({
      tone: "green",
      label: "Bayview said yes",
    });
    const no = boat({
      ownerOk: false,
      askedAt: asked.askedAt,
      declinedAt: now,
      declineReason: "BOOKED_ELSEWHERE",
    });
    expect(ownerEmblem("REQUESTED", [no], now, 48)).toMatchObject({
      tone: "red",
      label: "Bayview said no",
    });
    const taken = boat({ ownerOk: false, askedAt: asked.askedAt, dateTakenAt: now });
    expect(ownerEmblem("REQUESTED", [taken], now, 48)).toMatchObject({
      tone: "red",
      label: "Bayview said yes too late: the date was taken",
    });
  });

  it("nothing for KOS fleet, an ask not sent yet, or a trip that's over", () => {
    expect(
      ownerEmblem("CONFIRMED", [boat({ ownerIsHouse: true, ownerName: "KOS fleet" })], now, 48)
    ).toBeNull();
    expect(ownerEmblem("REQUESTED", [boat({ ownerOk: false })], now, 48)).toBeNull();
    expect(ownerEmblem("COMPLETED", [boat()], now, 48)).toBeNull();
  });

  it("a broker reads the owner, unnamed", () => {
    expect(ownerEmblem("QUOTED", [boat({ ownerName: "the owner" })], now, 48)).toMatchObject({
      label: "The owner said yes",
    });
  });
});

describe("tripEmblems", () => {
  it("payment, captain, then the owner's answer", () => {
    const paid = money({ paidCents: 103_990, balanceCents: 0, status: "PAID" });
    const kinds = tripEmblems({
      stage: "CONFIRMED",
      money: paid,
      boats: [boat()],
      now,
      notConfirmedAlertHours: 48,
    }).map((e) => e.kind);
    expect(kinds).toEqual(["payment", "captain", "owner"]);
    // Its money not worked out yet: the captain and the owner's answer still show.
    expect(
      tripEmblems({
        stage: "CONFIRMED",
        money: null,
        boats: [boat()],
        now,
        notConfirmedAlertHours: 48,
      }).map((e) => e.kind)
    ).toEqual(["captain", "owner"]);
    expect(
      tripEmblems({
        stage: "REQUESTED",
        money: money({ totalCents: 0 }),
        boats: [],
        now,
        notConfirmedAlertHours: 48,
      })
    ).toEqual([]);
  });
});
