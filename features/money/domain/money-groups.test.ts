import { describe, expect, it } from "vitest";
import type { AutoRow, DecisionRow, ProblemRow, RefundRow, StripeShortRow, ZelleRow } from "../money.types";
import {
  AUTO_HORIZON_DAYS,
  groupToCollect,
  groupToPay,
  nextRunTopUpCents,
  stripeShortRow,
  type BalanceFact,
  type FailedPayoutFact,
  type OwnerPayFact,
  type PayLineFact,
  type PendingRefundFact,
} from "./money-groups";

const MIAMI = "America/New_York";
const CHICAGO = "America/Chicago";
const at = (iso: string) => new Date(iso);
// Thu Nov 5, 2026, 9:00 AM EST: the mockups' "today".
const NOW = at("2026-11-05T14:00:00Z");
const TODAY = "2026-11-05";

function balance(over: Partial<BalanceFact> & { tripId: string }): BalanceFact {
  return {
    tripRef: `KOS-${over.tripId}`,
    customerName: "Guest",
    balanceCents: 100_00,
    dueDate: null,
    overdue: false,
    timezone: MIAMI,
    ...over,
  };
}

describe("groupToCollect", () => {
  it("puts overdue first, then due within 7 days, then later or no date", () => {
    const result = groupToCollect(
      [
        balance({ tripId: "later", dueDate: "2026-11-20", balanceCents: 500_00 }),
        balance({ tripId: "none", dueDate: null, balanceCents: 50_00 }),
        balance({ tripId: "soon", dueDate: "2026-11-11", balanceCents: 200_00 }),
        balance({ tripId: "edge", dueDate: "2026-11-12", balanceCents: 75_00 }),
        balance({ tripId: "late", dueDate: "2026-11-03", overdue: true, balanceCents: 1_804_22 }),
        balance({ tripId: "today", dueDate: TODAY, balanceCents: 10_00 }),
      ],
      NOW
    );
    expect(result.groups.map((g) => [g.key, g.rows.map((r) => r.tripId)])).toEqual([
      ["OVERDUE", ["late"]],
      ["THIS_WEEK", ["today", "soon"]],
      ["LATER", ["edge", "later", "none"]],
    ]);
    expect(result.totalCents).toBe(500_00 + 50_00 + 200_00 + 75_00 + 1_804_22 + 10_00);
    expect(result.trips).toBe(6);
    expect(result.groups[0].totalCents).toBe(1_804_22);
  });

  it("counts days late on overdue rows and days to go on the rest", () => {
    const [overdue, soon] = groupToCollect(
      [
        balance({ tripId: "a", dueDate: "2026-11-03", overdue: true }),
        balance({ tripId: "b", dueDate: "2026-11-07" }),
        balance({ tripId: "c" }),
      ],
      NOW
    ).groups;
    expect(overdue.rows[0].days).toBe(2);
    expect(soon.rows[0].days).toBe(2);
    const later = groupToCollect([balance({ tripId: "c" })], NOW).groups[0];
    expect(later.rows[0].days).toBeNull();
  });

  it("orders the most overdue first, then by size on the same due date", () => {
    const rows = groupToCollect(
      [
        balance({ tripId: "x", dueDate: "2026-11-04", overdue: true, balanceCents: 10_00 }),
        balance({ tripId: "y", dueDate: "2026-11-01", overdue: true, balanceCents: 5_00 }),
        balance({ tripId: "z", dueDate: "2026-11-04", overdue: true, balanceCents: 90_00 }),
      ],
      NOW
    ).groups[0].rows;
    expect(rows.map((r) => r.tripId)).toEqual(["y", "z", "x"]);
  });

  it("leaves out nothing owed, and shows no groups when nothing is", () => {
    const result = groupToCollect([balance({ tripId: "paid", balanceCents: 0 })], NOW);
    expect(result).toEqual({ groups: [], totalCents: 0, trips: 0 });
  });

  it("counts each row's days from today where its trip is", () => {
    // 12:30 AM Fri Nov 6 in Miami is still 11:30 PM Thu Nov 5 in Chicago.
    const lateNight = at("2026-11-06T05:30:00Z");
    const [miami, chicago] = groupToCollect(
      [
        balance({ tripId: "m", dueDate: "2026-11-08" }),
        balance({ tripId: "c", dueDate: "2026-11-08", timezone: CHICAGO }),
      ],
      lateNight
    ).groups[0].rows;
    expect([miami.tripId, miami.days]).toEqual(["m", 2]);
    expect([chicago.tripId, chicago.days]).toEqual(["c", 3]);
  });
});

function line(over: Partial<PayLineFact> & { tripBoatId: string }): PayLineFact {
  return {
    tripId: `trip-${over.tripBoatId}`,
    tripRef: `KOS-${over.tripBoatId}`,
    ownerAccountId: "harbor",
    boatName: "Lady Grey",
    // Wed Nov 4, 10:00 AM–2:00 PM EST.
    startsAt: at("2026-11-04T15:00:00Z"),
    endsAt: at("2026-11-04T19:00:00Z"),
    timezone: MIAMI,
    position: { unpaidCents: 1_850_00, uncoveredCents: 1_850_00, pendingCents: 0 },
    hold: null,
    payable: true,
    autoPaid: false,
    isHouse: false,
    suggestedAfterCancelCents: null,
    ...over,
  };
}

const OWNERS = new Map<string, OwnerPayFact>([
  ["harbor", { name: "Harbor Line Charters", zelleContact: "3055550142", bankLast4: null }],
  ["bayview", { name: "Bayview Marine LLC", zelleContact: null, bankLast4: "4421" }],
  ["palm", { name: "Palm Key Yachts", zelleContact: null, bankLast4: "0917" }],
]);

function failure(over: Partial<FailedPayoutFact> & { payoutId: string }): FailedPayoutFact {
  return {
    ownerAccountId: "palm",
    tripBoatId: `tb-${over.payoutId}`,
    tripId: "trip-1033",
    tripRef: "KOS-1033",
    boatName: "Aurelia",
    startsAt: at("2026-11-01T15:00:00Z"),
    timezone: MIAMI,
    method: "STRIPE",
    amountCents: 2_950_00,
    failureReason: "account_closed",
    sentAt: at("2026-11-04T15:00:00Z"),
    ...over,
  };
}

const pay = (lines: PayLineFact[], failed: FailedPayoutFact[] = [], now = NOW) =>
  groupToPay({ lines, owners: OWNERS, failed, now });

describe("groupToPay", () => {
  it("lists a Zelle owner's finished trip under Send by Zelle, due the day after", () => {
    const result = pay([line({ tripBoatId: "1036" })]);
    expect(result.groups.map((g) => g.key)).toEqual(["ZELLE"]);
    const row = result.groups[0].rows[0] as ZelleRow;
    expect(row).toMatchObject({
      kind: "ZELLE",
      ownerName: "Harbor Line Charters",
      tripRef: "KOS-1036",
      endedOn: "2026-11-04",
      dueOn: "2026-11-05",
      daysLate: 0,
      zelleContact: "3055550142",
      amountCents: 1_850_00,
      tripOn: "2026-11-04",
    });
    expect(result.zelleCents).toBe(1_850_00);
    expect(result.zelleCount).toBe(1);
  });

  it("sends by Zelle only what isn't already paid, held or on its way", () => {
    const result = pay([
      line({
        tripBoatId: "part",
        position: { unpaidCents: 1_000_00, uncoveredCents: 400_00, pendingCents: 0 },
      }),
      line({
        tripBoatId: "covered",
        position: { unpaidCents: 600_00, uncoveredCents: 0, pendingCents: 0 },
      }),
    ]);
    expect(result.groups[0].rows.map((r) => r.key)).toEqual(["zelle-part"]);
    expect(result.zelleCents).toBe(400_00);
  });

  it("waits for the trip to end before asking for a Zelle", () => {
    const result = pay([line({ tripBoatId: "ahead", payable: false })]);
    expect(result.groups).toEqual([]);
    expect(result.zelleCount).toBe(0);
  });

  it("orders Zelle by due date: the most days late first", () => {
    const rows = pay([
      line({ tripBoatId: "today" }),
      line({
        tripBoatId: "late",
        startsAt: at("2026-11-01T15:00:00Z"),
        endsAt: at("2026-11-01T19:00:00Z"),
      }),
      // Ended this morning: due tomorrow.
      line({ tripBoatId: "tomorrow", endsAt: at("2026-11-05T13:00:00Z") }),
    ]).groups[0].rows as ZelleRow[];
    expect(rows.map((r) => [r.key, r.daysLate])).toEqual([
      ["zelle-late", 3],
      ["zelle-today", 0],
      ["zelle-tomorrow", -1],
    ]);
  });

  it("goes automatically for direct deposit, with the run's local date", () => {
    const result = pay([
      // KOS-1042: Sat Nov 7, ends 2:00 PM EST, releases Sun Nov 8.
      line({
        tripBoatId: "1042",
        ownerAccountId: "bayview",
        boatName: "Kismet",
        startsAt: at("2026-11-07T15:00:00Z"),
        endsAt: at("2026-11-07T19:00:00Z"),
        payable: false,
        autoPaid: true,
        position: { unpaidCents: 2_400_00, uncoveredCents: 0, pendingCents: 0 },
      }),
      // Chicago, ends Sun Nov 8 at 7:00 PM CST: releases Mon Nov 9.
      line({
        tripBoatId: "1047",
        ownerAccountId: "bayview",
        timezone: CHICAGO,
        startsAt: at("2026-11-08T19:00:00Z"),
        endsAt: at("2026-11-09T01:00:00Z"),
        payable: false,
        autoPaid: true,
        position: { unpaidCents: 3_450_00, uncoveredCents: 1_000_00, pendingCents: 0 },
      }),
    ]);
    expect(result.groups.map((g) => g.key)).toEqual(["AUTO"]);
    const rows = result.groups[0].rows as AutoRow[];
    expect(rows.map((r) => [r.tripRef, r.releasesOn, r.amountCents, r.bankLast4])).toEqual([
      ["KOS-1042", "2026-11-08", 2_400_00, "4421"],
      ["KOS-1047", "2026-11-09", 3_450_00, "4421"],
    ]);
    expect(result.groups[0].totalCents).toBe(5_850_00);
    expect(result.zelleCents).toBe(0);
  });

  it("never prints a release date in the past", () => {
    // Ended Mon Nov 2; its run (Tue Nov 3) has passed, so the next run (Fri Nov 6, as now is past 10 AM) shows.
    const late = at("2026-11-05T16:00:00Z");
    const [row] = pay(
      [
        line({
          tripBoatId: "missed",
          ownerAccountId: "bayview",
          startsAt: at("2026-11-02T15:00:00Z"),
          endsAt: at("2026-11-02T19:00:00Z"),
          autoPaid: true,
        }),
      ],
      [],
      late
    ).groups[0].rows as AutoRow[];
    expect(row.releasesOn).toBe("2026-11-06");
  });

  it("leaves direct deposit for trips far ahead off the list, and marks one on its way", () => {
    const ahead = new Date(NOW.getTime() + (AUTO_HORIZON_DAYS + 1) * 86_400_000);
    const rows = pay([
      line({ tripBoatId: "far", autoPaid: true, payable: false, startsAt: ahead, endsAt: ahead }),
      line({
        tripBoatId: "sending",
        autoPaid: true,
        position: { unpaidCents: 900_00, uncoveredCents: 0, pendingCents: 900_00 },
      }),
      line({
        tripBoatId: "paid",
        autoPaid: true,
        position: { unpaidCents: 0, uncoveredCents: 0, pendingCents: 0 },
      }),
    ]).groups.flatMap((g) => g.rows) as AutoRow[];
    expect(rows.map((r) => [r.key, r.sending])).toEqual([["auto-sending", true]]);
  });

  it("lists owner pay waiting on a decision, with the suggestion", () => {
    const result = pay([
      line({
        tripBoatId: "1031",
        hold: "CANCELLED_AWAITING_DECISION",
        suggestedAfterCancelCents: 480_00,
      }),
      line({ tripBoatId: "dropped", hold: "DROPPED_AWAITING_DECISION" }),
      line({ tripBoatId: "dispute", hold: "DISPUTE_OPEN" }),
      line({ tripBoatId: "lost", hold: "NOT_BOOKED" }),
    ]);
    expect(result.groups.map((g) => g.key)).toEqual(["DECISION"]);
    const rows = result.groups[0].rows as DecisionRow[];
    expect(rows.map((r) => [r.tripRef, r.why, r.suggestedCents])).toEqual([
      ["KOS-1031", "CANCELLED", 480_00],
      ["KOS-dropped", "DROPPED", null],
    ]);
    expect(result.groups[0].totalCents).toBe(480_00);
  });

  it("lists failed payouts newest first, and not also as going automatically", () => {
    const result = pay(
      [
        line({
          tripBoatId: "tb-p1",
          ownerAccountId: "palm",
          autoPaid: true,
          position: { unpaidCents: 2_950_00, uncoveredCents: 0, pendingCents: 0 },
        }),
      ],
      [
        failure({ payoutId: "p1", sentAt: at("2026-11-03T15:00:00Z") }),
        failure({ payoutId: "p2", tripBoatId: "tb-p2", sentAt: at("2026-11-04T15:00:00Z") }),
      ]
    );
    expect(result.groups.map((g) => g.key)).toEqual(["PROBLEMS"]);
    const rows = result.groups[0].rows as ProblemRow[];
    expect(rows.map((r) => [r.payoutId, r.ownerName, r.bankLast4, r.sentOn])).toEqual([
      ["p2", "Palm Key Yachts", "0917", "2026-11-04"],
      ["p1", "Palm Key Yachts", "0917", "2026-11-03"],
    ]);
  });

  it("never pays out KOS fleet, and keeps the groups in the screen's order", () => {
    const result = pay(
      [
        line({ tripBoatId: "fleet", isHouse: true }),
        line({ tripBoatId: "decide", hold: "REFUNDED_BEFORE_TRIP" }),
        line({ tripBoatId: "auto", autoPaid: true }),
        line({ tripBoatId: "zelle" }),
      ],
      [failure({ payoutId: "p" })]
    );
    expect(result.groups.map((g) => g.key)).toEqual(["ZELLE", "AUTO", "DECISION", "PROBLEMS"]);
    expect(result.groups.flatMap((g) => g.rows).some((r) => r.key.endsWith("fleet"))).toBe(false);
  });

  it("names an owner it couldn't load plainly", () => {
    const [row] = pay([line({ tripBoatId: "x", ownerAccountId: "gone" })]).groups[0].rows as ZelleRow[];
    expect(row.ownerName).toBe("Owner");
  });
});

describe("Send the balance link on To collect", () => {
  it("says how to reach the guest, or nothing when there's no way", () => {
    const rows = groupToCollect(
      [
        balance({ tripId: "email", contact: { email: true, sms: false } }),
        balance({ tripId: "text", contact: { email: false, sms: true } }),
        balance({ tripId: "none", contact: { email: false, sms: false } }),
        balance({ tripId: "unknown" }),
      ],
      NOW
    ).groups.flatMap((g) => g.rows);
    const send = Object.fromEntries(rows.map((r) => [r.tripId, r.send]));
    expect(send).toEqual({
      email: { email: true, sms: false },
      text: { email: false, sms: true },
      none: null,
      unknown: null,
    });
  });
});

function refund(over: Partial<PendingRefundFact> & { refundId: string }): PendingRefundFact {
  return {
    tripId: "trip-1031",
    tripRef: "KOS-1031",
    guestName: "Ben Carter",
    method: "Zelle",
    amountCents: 1_669_04,
    // Mon Nov 2, 10:00 AM EST.
    createdAt: at("2026-11-02T15:00:00Z"),
    timezone: MIAMI,
    ...over,
  };
}

describe("guests' hand refunds on To pay", () => {
  it("lists them under Send by Zelle, after owners already late, and counts them in the total", () => {
    const result = groupToPay({
      lines: [
        line({ tripBoatId: "late", endsAt: at("2026-11-02T19:00:00Z") }),
        line({ tripBoatId: "today" }),
      ],
      owners: OWNERS,
      failed: [],
      refunds: [refund({ refundId: "r1" })],
      now: NOW,
    });
    const [send] = result.groups;
    expect(send.key).toBe("ZELLE");
    expect(send.rows.map((r) => r.key)).toEqual(["zelle-late", "refund-r1", "zelle-today"]);
    expect(send.rows[1] as RefundRow).toMatchObject({
      kind: "REFUND",
      guestName: "Ben Carter",
      method: "Zelle",
      sinceOn: "2026-11-02",
      daysWaiting: 3,
    });
    expect(result.zelleCount).toBe(3);
    expect(result.zelleCents).toBe(2 * 1_850_00 + 1_669_04);
  });
});

describe("Stripe balance short", () => {
  // Sat Nov 7, 10:00 AM–2:00 PM EST: the run releases it Sun Nov 8.
  const sat = { startsAt: at("2026-11-07T15:00:00Z"), endsAt: at("2026-11-07T19:00:00Z") };
  const SAT_EVENING = at("2026-11-07T23:00:00Z");

  it("adds up what the next run tops up from KOS's balance: direct deposit only, nothing held", () => {
    const lines = [
      line({ tripBoatId: "a", autoPaid: true, ...sat, position: { unpaidCents: 2_400_00, uncoveredCents: 1_200_00, pendingCents: 0 } }),
      line({ tripBoatId: "b", autoPaid: true, ...sat, position: { unpaidCents: 3_100_00, uncoveredCents: 3_100_00, pendingCents: 0 } }),
      // Zelle, held by a dispute, KOS fleet, fully held, and next week's: none of them.
      line({ tripBoatId: "zelle", ...sat }),
      line({ tripBoatId: "held", autoPaid: true, ...sat, hold: "DISPUTE_OPEN" }),
      line({ tripBoatId: "fleet", autoPaid: true, ...sat, isHouse: true }),
      line({ tripBoatId: "covered", autoPaid: true, ...sat, position: { unpaidCents: 1_000_00, uncoveredCents: 0, pendingCents: 0 } }),
      line({ tripBoatId: "later", autoPaid: true, startsAt: at("2026-11-12T15:00:00Z"), endsAt: at("2026-11-12T19:00:00Z") }),
    ];
    expect(nextRunTopUpCents(lines, SAT_EVENING)).toBe(4_300_00);
  });

  it("is a problem only when the balance can't cover it", () => {
    expect(stripeShortRow(5_500_00, 4_300_00, SAT_EVENING, MIAMI)).toEqual({
      key: "stripe-short",
      kind: "STRIPE_SHORT",
      dueCents: 5_500_00,
      availableCents: 4_300_00,
      shortCents: 1_200_00,
      runOn: "2026-11-08",
    } satisfies StripeShortRow);
    expect(stripeShortRow(5_500_00, 5_500_00, SAT_EVENING, MIAMI)).toBeNull();
    expect(stripeShortRow(0, 0, SAT_EVENING, MIAMI)).toBeNull();
    // The balance couldn't be read: say nothing rather than guess.
    expect(stripeShortRow(5_500_00, null, SAT_EVENING, MIAMI)).toBeNull();
  });

  it("goes first under Problems", () => {
    const short = stripeShortRow(5_500_00, 4_300_00, SAT_EVENING, MIAMI);
    const result = groupToPay({ lines: [], owners: OWNERS, failed: [failure({ payoutId: "p" })], stripeShort: short, now: NOW });
    expect(result.groups[0].rows.map((r) => r.kind)).toEqual(["STRIPE_SHORT", "FAILED"]);
  });
});
