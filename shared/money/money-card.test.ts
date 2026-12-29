import { describe, expect, it } from "vitest";
import {
  moneyCard,
  type MoneyCardBroker,
  type MoneyCardFacts,
  type MoneyCardLine,
} from "./money-card";

type Line = MoneyCardFacts["lines"][number];
type Payment = MoneyCardFacts["payments"][number];
type Boat = MoneyCardFacts["boats"][number];

const line = (kind: Line["kind"], amountCents: number, l: Partial<Line> = {}): Line => ({
  kind,
  amountCents,
  tripBoatId: kind === "CHARTER" || kind === "CLEANING" ? "tb1" : null,
  kosCostCents: null,
  refundId: null,
  label: null,
  vendor: null,
  ...l,
});

const payment = (id: string, amountCents: number, p: Partial<Payment> = {}): Payment => ({
  id,
  amountCents,
  state: "SUCCEEDED",
  method: "CARD",
  receivedAt: new Date("2026-10-19T18:00:00Z"),
  stripeFeeCents: null,
  reference: null,
  option: null,
  ...p,
});

/** Kismet (Azimut 55), Sat Nov 7 2026, 10:00 AM–2:00 PM EST, Bayview Marine LLC by direct deposit. */
const kismet = (b: Partial<Boat> = {}): Boat => ({
  tripBoatId: "tb1",
  ownerAccountId: "bayview",
  ownerIsHouse: false,
  ownerPayCents: 240_000,
  ownerPaySetAt: new Date("2026-10-18T20:00:00Z"),
  captainCostCents: 25_000,
  startsAt: new Date("2026-11-07T15:00:00Z"),
  endsAt: new Date("2026-11-07T19:00:00Z"),
  removedAt: null,
  boatName: "Kismet",
  ownerName: "Bayview Marine LLC",
  captainName: "Dan Ortiz",
  payoutMethod: "STRIPE",
  payNote: "4-hour net",
  payoutOn: "2026-11-08",
  paidOutOn: null,
  ...b,
});

const deposit = payment("p1", 166_904, { option: "DEPOSIT", stripeFeeCents: 4_870 });
const zelleBalance = payment("p2", 166_904, {
  method: "ZELLE",
  receivedAt: new Date("2026-10-30T16:00:00Z"),
  reference: "8841",
});

/** KOS-1042 (PORTALS 8.1): $3,338.08, the deposit by card Oct 19 and the balance by Zelle Oct 30. */
const kos1042 = (f: Partial<MoneyCardFacts> = {}): MoneyCardFacts => ({
  tripId: "t1042",
  stage: "CONFIRMED",
  serviceFeeBps: 399,
  closedAt: null,
  lines: [
    line("CHARTER", 276_000, { label: "Charter · Kismet · 4 hours" }),
    line("CLEANING", 15_000, { label: "Cleaning" }),
    line("ADD_ON", 30_000, { label: "Seabob", kosCostCents: 20_000 }),
    line("SERVICE_FEE", 12_808, { label: "Service fee" }),
  ],
  payments: [deposit, zelleBalance],
  refunds: [],
  disputes: [],
  boats: [kismet()],
  costs: [],
  commissions: [],
  schedule: {
    depositBps: 5000,
    balanceDueDays: 7,
    balanceDueOn: null,
    firstStartLocalDate: "2026-11-07",
    payLater: false,
  },
  ...f,
});

/** 10% of the trip price (Luke's B42). */
const coastline: MoneyCardBroker = {
  name: "Coastline Concierge",
  rateBps: 1000,
  basis: "TRIP_PRICE",
  payableOn: "2026-11-08",
};

const card = (
  facts: MoneyCardFacts,
  today = "2026-11-01",
  broker: MoneyCardBroker | null = coastline
) => moneyCard({ facts, today, broker });

/** What a reader sees on each line. */
const shown = (lines: readonly MoneyCardLine[]) =>
  lines.map((l) => ({ label: l.label, amountCents: l.amountCents, detail: l.detail }));
const find = (lines: readonly MoneyCardLine[], kind: MoneyCardLine["kind"]) => {
  const found = lines.find((l) => l.kind === kind);
  if (!found) throw new Error(`No ${kind} line`);
  return found;
};
const sum = (lines: readonly MoneyCardLine[]) => lines.reduce((a, l) => a + l.amountCents, 0);

describe("moneyCard: PORTALS 8.1's worked example, to the cent", () => {
  const c = card(kos1042());

  it("reads Guest pays top to bottom", () => {
    expect(shown(c.guest)).toEqual([
      { label: "Charter · Kismet · 4 hours", amountCents: 276_000, detail: null },
      { label: "Cleaning", amountCents: 15_000, detail: null },
      { label: "Seabob", amountCents: 30_000, detail: null },
      { label: "Service fee 3.99%", amountCents: 12_808, detail: null },
      { label: "Total", amountCents: 333_808, detail: null },
      { label: "Deposit · card · Oct 19", amountCents: -166_904, detail: "50%" },
      {
        label: "Balance · Zelle · Oct 30 · ref 8841",
        amountCents: -166_904,
        detail: "Was due Sat, Oct 31",
      },
      { label: "Left to pay", amountCents: 0, detail: "Paid in full" },
    ]);
  });

  it("reads Where it goes top to bottom", () => {
    expect(shown(c.whereItGoes)).toEqual([
      { label: "Guest pays", amountCents: 333_808, detail: null },
      {
        label: "Owner gets · Bayview Marine LLC",
        amountCents: -240_000,
        detail: "4-hour net · direct deposit · releases Sun, Nov 8",
      },
      {
        label: "Captain and costs",
        amountCents: -45_000,
        detail: "Captain Dan Ortiz $250 · Seabob vendor $200",
      },
      { label: "KOS keeps", amountCents: 48_808, detail: "14.6% of what the guest pays" },
      {
        label: "Broker commission · Coastline Concierge",
        amountCents: -33_381, // 10% of $3,338.08 = $333.808
        detail: "10% of the trip price · owed, payable Sun, Nov 8 by Zelle",
      },
      { label: "Stripe fees", amountCents: -4_870, detail: "On the card deposit" },
      { label: "KOS net", amountCents: 10_557, detail: null },
    ]);
  });

  it("says when each line's money moves", () => {
    const moves = Object.fromEntries([...c.guest, ...c.whereItGoes].map((l) => [l.key, l.moves]));
    expect(moves["payment-p1"]).toEqual({ what: "RECEIVED", on: "2026-10-19" });
    expect(moves["payment-p2"]).toEqual({ what: "RECEIVED", on: "2026-10-30" });
    expect(moves["owner-tb1"]).toEqual({ what: "RELEASES", on: "2026-11-08" });
    expect(moves.commission).toEqual({ what: "PAYABLE", on: "2026-11-08" });
  });

  it("marks the totals, and points payment and owner lines at their records", () => {
    expect(c.guest.filter((l) => l.strong).map((l) => l.label)).toEqual(["Total", "Left to pay"]);
    expect(c.whereItGoes.filter((l) => l.strong).map((l) => l.label)).toEqual([
      "KOS keeps",
      "KOS net",
    ]);
    expect(find(c.guest, "PAYMENT").paymentId).toBe("p1");
    expect(find(c.whereItGoes, "OWNER").tripBoatId).toBe("tb1");
  });

  it("gives the broker one line in place of Where it goes (8.3), and no amber line", () => {
    expect(c.forBroker).toMatchObject({
      label: "Your commission",
      amountCents: 33_381,
      detail: "estimate until the trip is done",
    });
    expect(c.lowMargin).toBe(false);
  });

  it("adds up: lines to the total, the total less payments to what's left, KOS keeps less commission and fees to KOS net", () => {
    expect(sum(c.guest.filter((l) => l.kind === "LINE"))).toBe(find(c.guest, "TOTAL").amountCents);
    const moved = c.guest.filter((l) =>
      ["TOTAL", "PAYMENT", "REFUND", "CHARGEBACK"].includes(l.kind)
    );
    expect(sum(moved)).toBe(find(c.guest, "LEFT").amountCents);
    const toKeeps = c.whereItGoes.filter((l) =>
      ["GUEST_PAYS", "OWNER", "COSTS", "TAX"].includes(l.kind)
    );
    expect(sum(toKeeps)).toBe(find(c.whereItGoes, "KOS_KEEPS").amountCents);
    const toNet = c.whereItGoes.filter((l) =>
      ["KOS_KEEPS", "COMMISSION", "STRIPE_FEES"].includes(l.kind)
    );
    expect(sum(toNet)).toBe(find(c.whereItGoes, "KOS_NET").amountCents);
  });
});

describe("moneyCard: days", () => {
  it("names the year only for a day outside the year the card is read in", () => {
    // Read in January, the autumn's payments and days say 2026.
    const lastYear = card(kos1042(), "2027-01-02");
    expect(shown(lastYear.guest.filter((l) => l.kind === "PAYMENT"))).toEqual([
      { label: "Deposit · card · Oct 19, 2026", amountCents: -166_904, detail: "50%" },
      {
        label: "Balance · Zelle · Oct 30, 2026 · ref 8841",
        amountCents: -166_904,
        detail: "Was due Sat, Oct 31, 2026",
      },
    ]);
    expect(find(lastYear.whereItGoes, "OWNER").detail).toBe(
      "4-hour net · direct deposit · releases Sun, Nov 8, 2026"
    );
    expect(find(lastYear.whereItGoes, "COMMISSION").detail).toBe(
      "10% of the trip price · owed, payable Sun, Nov 8, 2026 by Zelle"
    );

    // A payout in the new year, read in this one.
    const nextYear = card(kos1042({ boats: [kismet({ payoutOn: "2027-01-04" })] }));
    expect(find(nextYear.whereItGoes, "OWNER").detail).toBe(
      "4-hour net · direct deposit · releases Mon, Jan 4, 2027"
    );
  });

  it("dates money on the team's clock, as Financials counts it, wherever the trip is", () => {
    // 8:00 PM in Miami on Nov 30 is Dec 1 in Athens, and in UTC.
    const evening = new Date("2026-12-01T01:00:00Z");
    // 12:30 AM in Miami on Dec 1 is still Nov 30 in Chicago.
    const afterMidnight = new Date("2026-12-01T05:30:00Z");
    const facts = kos1042({
      payments: [
        payment("p1", 166_904, { option: "DEPOSIT", receivedAt: evening }),
        payment("p2", 166_904, { method: "ZELLE", receivedAt: afterMidnight }),
      ],
      refunds: [
        {
          id: "r1",
          paymentId: "p1",
          amountCents: 1_000,
          kind: "REFUND",
          status: "SUCCEEDED",
          refundedAt: evening,
          createdAt: evening,
        },
      ],
      disputes: [
        { id: "d1", paymentId: "p1", amountCents: 2_000, status: "LOST", closedAt: evening },
      ],
    });
    const { guest } = card(facts, "2026-12-01");
    const moved = guest.filter((l) => l.moves?.on && l.kind !== "LEFT");
    expect(moved.map((l) => [l.kind, l.moves?.on, l.label])).toEqual([
      ["PAYMENT", "2026-11-30", "Deposit · card · Nov 30"],
      ["REFUND", "2026-11-30", "Refund · card · Nov 30"],
      ["CHARGEBACK", "2026-11-30", "Chargeback · card · Nov 30"],
      ["PAYMENT", "2026-12-01", "Balance · Zelle · Dec 1"],
    ]);
  });
});

describe("moneyCard: the guest's side", () => {
  it("shows 9.3's mock state on Thu, Oct 29: the balance due Sat, Oct 31", () => {
    const c = card(kos1042({ payments: [deposit] }), "2026-10-29");
    expect(shown(c.guest.slice(-2))).toEqual([
      { label: "Deposit · card · Oct 19", amountCents: -166_904, detail: "50%" },
      { label: "Balance due", amountCents: 166_904, detail: "Sat, Oct 31" },
    ]);
    expect(find(c.guest, "LEFT").moves).toEqual({ what: "DUE", on: "2026-10-31" });
  });

  it("says an unpaid balance is overdue after its day", () => {
    const left = find(card(kos1042({ payments: [deposit] }), "2026-11-01").guest, "LEFT");
    expect(left).toMatchObject({ label: "Balance due", detail: "Overdue, was due Sat, Oct 31" });
    expect(left.moves).toEqual({ what: "OVERDUE", on: "2026-10-31" });
  });

  it("says Pay later in place of a due date", () => {
    const facts = kos1042({ payments: [deposit] });
    const left = find(
      card({ ...facts, schedule: { ...facts.schedule, payLater: true } }, "2026-11-01").guest,
      "LEFT"
    );
    expect(left).toMatchObject({ label: "Balance due", detail: "Pay later", moves: null });
  });

  it("offers the deposit on an unpaid quote, and owes the commission only once booked", () => {
    const c = card(kos1042({ stage: "QUOTED", payments: [] }), "2026-10-18");
    expect(find(c.guest, "LEFT")).toMatchObject({
      label: "Left to pay",
      amountCents: 333_808,
      detail: "A $1,669.04 deposit reserves it",
    });
    const commission = find(c.whereItGoes, "COMMISSION");
    expect(commission.detail).toBe("10% of the trip price · owed once booked");
    expect(commission.moves).toBeNull();
  });

  it("names hand-recorded payments by order: the deposit, then the balance", () => {
    const c = card(
      kos1042({ payments: [{ ...deposit, option: null, method: "ZELLE" }, zelleBalance] })
    );
    expect(c.guest.filter((l) => l.kind === "PAYMENT").map((l) => l.label)).toEqual([
      "Deposit · Zelle · Oct 19",
      "Balance · Zelle · Oct 30 · ref 8841",
    ]);
  });

  it("calls a payment that isn't the deposit or the last of it a Payment", () => {
    const c = card(
      kos1042({
        payments: [
          payment("p1", 100_000, { method: "CASH" }),
          payment("p2", 50_000, { method: "CASH" }),
        ],
      }),
      "2026-10-20"
    );
    expect(c.guest.filter((l) => l.kind === "PAYMENT").map((l) => l.label)).toEqual([
      "Payment · cash · Oct 19",
      "Payment · cash · Oct 19",
    ]);
  });

  it("hides a payment corrected away, and shows what's left of one corrected in part", () => {
    const c = card(
      kos1042({
        payments: [
          deposit,
          zelleBalance,
          payment("p3", 5_000, { method: "CASH" }),
          payment("p4", 9_000),
        ],
        refunds: [
          {
            id: "c1",
            paymentId: "p3",
            kind: "CORRECTION",
            amountCents: 5_000,
            status: "SUCCEEDED",
            refundedAt: new Date("2026-10-31T12:00:00Z"),
            createdAt: new Date("2026-10-31T12:00:00Z"),
          },
          {
            id: "c2",
            paymentId: "p4",
            kind: "CORRECTION",
            amountCents: 4_000,
            status: "SUCCEEDED",
            refundedAt: new Date("2026-10-31T12:00:00Z"),
            createdAt: new Date("2026-10-31T12:00:00Z"),
          },
        ],
      })
    );
    const payments = c.guest.filter((l) => l.kind === "PAYMENT");
    expect(payments.map((l) => l.paymentId)).toEqual(["p1", "p4", "p2"]);
    expect(payments[1].amountCents).toBe(-5_000);
    expect(find(c.guest, "LEFT")).toMatchObject({ label: "Refund due", amountCents: 5_000 });
  });

  /** The balance by bank debit, submitted and still clearing (rule 8.3: off since 2026-12-26). */
  const clearingBalance = payment("p2", 166_904, {
    method: "BANK_DEBIT",
    state: "PROCESSING",
    receivedAt: null,
    option: "BALANCE",
  });

  it("shows a bank payment that covers the balance as clearing: its own line, nothing to collect, never overdue", () => {
    // The day after the balance was due.
    const c = card(kos1042({ payments: [deposit, clearingBalance] }), "2026-11-01");
    expect(shown(c.guest).slice(-3)).toEqual([
      { label: "Deposit · card · Oct 19", amountCents: -166_904, detail: "50%" },
      {
        label: "Balance · bank debit · clearing",
        amountCents: -166_904,
        detail: "Not received yet",
      },
      {
        label: "Balance clearing",
        amountCents: 166_904,
        detail: "A bank payment covers it · nothing to collect",
      },
    ]);
    expect(find(c.guest, "CLEARING")).toMatchObject({
      paymentId: "p2",
      moves: { what: "CLEARING", on: null },
    });
    expect(find(c.guest, "LEFT").moves).toEqual({ what: "CLEARING", on: null });
    // What's left is still the total less the money received: the clearing line is no part of it.
    const moved = c.guest.filter((l) => ["TOTAL", "PAYMENT"].includes(l.kind));
    expect(sum(moved)).toBe(find(c.guest, "LEFT").amountCents);
  });

  it("keeps the balance clearing when money recorded by hand leaves less than the bank payment covers, and says what goes back", () => {
    // KOS-1054's shape: most of the balance taken by Zelle while the bank payment cleared.
    const c = card(
      kos1042({
        payments: [
          deposit,
          payment("p3", 160_000, { method: "ZELLE", receivedAt: new Date("2026-10-30T16:00:00Z") }),
          clearingBalance,
        ],
      }),
      "2026-11-01"
    );
    // $1,669.04 clearing for the $69.04 left: the other $1,600.00 is the guest's.
    expect(find(c.guest, "LEFT")).toMatchObject({
      label: "Balance clearing",
      amountCents: 6_904,
      detail: "A bank payment covers it · nothing to collect · $1,600.00 to refund if it lands",
    });
  });

  it("says what goes back before a refund still pending", () => {
    const c = card(
      kos1042({
        payments: [
          deposit,
          payment("p3", 160_000, { method: "ZELLE", receivedAt: new Date("2026-10-30T16:00:00Z") }),
          clearingBalance,
        ],
        refunds: [
          {
            id: "r1",
            paymentId: "p1",
            kind: "REFUND",
            amountCents: 1_000,
            status: "PENDING",
            refundedAt: null,
            createdAt: new Date("2026-10-31T12:00:00Z"),
          },
        ],
      }),
      "2026-11-01"
    );
    expect(find(c.guest, "LEFT").detail).toBe(
      "A bank payment covers it · nothing to collect · $1,600.00 to refund if it lands · $10.00 refund pending"
    );
  });

  it("says all of a bank payment still clearing goes back when the trip is already paid in full", () => {
    // The whole balance taken by Zelle while the bank payment for it cleared.
    const c = card(kos1042({ payments: [deposit, zelleBalance, clearingBalance] }), "2026-11-01");
    expect(find(c.guest, "LEFT")).toMatchObject({
      label: "Left to pay",
      amountCents: 0,
      detail: "Paid in full · $1,669.04 clearing · $1,669.04 to refund if it lands",
      moves: null,
    });
  });

  it("says a bank payment still clearing goes back too when the trip is already paid past its total", () => {
    const c = card(
      kos1042({
        payments: [
          deposit,
          zelleBalance,
          payment("p4", 5_000, { method: "ZELLE", receivedAt: new Date("2026-10-30T17:00:00Z") }),
          clearingBalance,
        ],
      }),
      "2026-11-01"
    );
    expect(find(c.guest, "LEFT")).toMatchObject({
      label: "Refund due",
      amountCents: 5_000,
      detail: "Paid more than the total · $1,669.04 clearing · $1,669.04 to refund if it lands too",
    });
  });

  it("keeps the whole balance due when a bank payment clearing covers part of it, and says what to collect", () => {
    // The price went up $200.00 after the guest paid the balance by bank debit.
    const facts = kos1042({
      payments: [deposit, clearingBalance],
      lines: [...kos1042().lines, line("ADD_ON", 20_000, { label: "Jet ski" })],
    });
    const before = find(card(facts, "2026-10-29").guest, "LEFT");
    expect(before).toMatchObject({
      label: "Balance due",
      amountCents: 186_904,
      detail: "Sat, Oct 31 · $1,669.04 clearing · $200.00 to collect",
    });
    expect(before.moves).toEqual({ what: "DUE", on: "2026-10-31" });
    const after = find(card(facts, "2026-11-01").guest, "LEFT");
    expect(after).toMatchObject({
      label: "Balance due",
      amountCents: 186_904,
      detail: "Overdue, was due Sat, Oct 31 · $1,669.04 clearing · $200.00 to collect",
    });
    expect(after.moves).toEqual({ what: "OVERDUE", on: "2026-10-31" });
  });

  it("notes a refund still pending beside a balance that's clearing", () => {
    const c = card(
      kos1042({
        payments: [deposit, clearingBalance],
        refunds: [
          {
            id: "r1",
            paymentId: "p1",
            kind: "REFUND",
            amountCents: 1_000,
            status: "PENDING",
            refundedAt: null,
            createdAt: new Date("2026-10-29T12:00:00Z"),
          },
        ],
      }),
      "2026-10-29"
    );
    expect(find(c.guest, "LEFT").detail).toBe(
      "A bank payment covers it · nothing to collect · $10.00 refund pending"
    );
  });

  it("leaves a quote's whole total to pay while its deposit clears, with what's clearing beside it", () => {
    const c = card(
      kos1042({
        stage: "QUOTED",
        payments: [
          payment("p1", 166_904, {
            method: "BANK_DEBIT",
            state: "PROCESSING",
            receivedAt: null,
            option: "DEPOSIT",
          }),
        ],
      }),
      "2026-10-20"
    );
    expect(shown(c.guest).slice(-2)).toEqual([
      {
        label: "Deposit · bank debit · clearing",
        amountCents: -166_904,
        detail: "Not received yet",
      },
      { label: "Left to pay", amountCents: 333_808, detail: "$1,669.04 clearing" },
    ]);
  });

  it("shows a cancelled trip's refund and what was kept", () => {
    const c = card(
      kos1042({
        stage: "CANCELLED",
        closedAt: new Date("2026-10-25T12:00:00Z"),
        payments: [deposit],
        refunds: [
          {
            id: "r1",
            paymentId: "p1",
            kind: "REFUND",
            amountCents: 66_904,
            status: "SUCCEEDED",
            refundedAt: new Date("2026-10-25T14:00:00Z"),
            createdAt: new Date("2026-10-25T14:00:00Z"),
          },
        ],
        boats: [kismet({ ownerPayCents: 72_000, captainCostCents: null })],
        lines: kos1042().lines.map((l) => ({ ...l, kosCostCents: null })),
      })
    );
    expect(shown(c.guest.slice(-3))).toEqual([
      { label: "Deposit · card · Oct 19", amountCents: -166_904, detail: "50%" },
      { label: "Refund · card · Oct 25", amountCents: 66_904, detail: null },
      { label: "Kept", amountCents: 100_000, detail: null },
    ]);
    expect(find(c.guest, "REFUND").moves).toEqual({ what: "REFUNDED", on: "2026-10-25" });
    expect(c.whereItGoes[0]).toMatchObject({
      label: "Guest pays",
      amountCents: 100_000,
      detail: "What was kept after the cancellation",
    });
    // KOS keeps $1,000 − $720 = $280; the commission is 10% of the $1,000 kept, whatever KOS keeps
    expect(find(c.whereItGoes, "KOS_KEEPS").amountCents).toBe(28_000);
    expect(find(c.whereItGoes, "COMMISSION").amountCents).toBe(-10_000);
  });

  it("shows a lost chargeback as money taken back", () => {
    const c = card(
      kos1042({
        disputes: [
          {
            id: "d1",
            paymentId: "p1",
            amountCents: 166_904,
            status: "LOST",
            closedAt: new Date("2026-11-20T15:00:00Z"),
          },
        ],
      }),
      "2026-11-21"
    );
    expect(find(c.guest, "CHARGEBACK")).toMatchObject({
      label: "Chargeback · card · Nov 20",
      amountCents: 166_904,
      moves: { what: "CHARGED_BACK", on: "2026-11-20" },
    });
    expect(find(c.guest, "LEFT")).toMatchObject({ label: "Balance due", amountCents: 166_904 });
  });

  it("shows nothing going anywhere on a lost trip", () => {
    const c = card(
      kos1042({ stage: "LOST", payments: [], closedAt: new Date("2026-10-20T00:00:00Z") })
    );
    expect(find(c.guest, "LEFT")).toMatchObject({ label: "Kept", amountCents: 0 });
    expect(c.whereItGoes).toEqual([]);
    expect(c.forBroker).toMatchObject({ amountCents: 0, detail: null });
    expect(c.lowMargin).toBe(false);
  });
});

describe("moneyCard: where it goes", () => {
  it("is 8.4's KOS fleet variant: no owner pay, so KOS keeps 86.5%, and the commission is still $333.81", () => {
    const fleet = kismet({
      ownerAccountId: "kos-fleet",
      ownerIsHouse: true,
      ownerName: "KOS fleet",
      ownerPayCents: null,
      payoutMethod: null,
      payNote: null,
      payoutOn: null,
    });
    const c = card(kos1042({ boats: [fleet] }));
    expect(shown(c.whereItGoes.slice(1, 5))).toEqual([
      { label: "Owner gets · KOS fleet", amountCents: 0, detail: "Kept by KOS" },
      {
        label: "Captain and costs",
        amountCents: -45_000,
        detail: "Captain Dan Ortiz $250 · Seabob vendor $200",
      },
      { label: "KOS keeps", amountCents: 288_808, detail: "86.5% of what the guest pays" },
      {
        label: "Broker commission · Coastline Concierge",
        amountCents: -33_381,
        detail: "10% of the trip price · owed, payable Sun, Nov 8 by Zelle",
      },
    ]);
  });

  it("flags 8.5's low margin: a $1,200-net boat at 15% with a $200 captain keeps 2.4%", () => {
    const c = card(
      kos1042({
        stage: "QUOTED",
        payments: [],
        lines: [
          line("CHARTER", 138_000, { label: "Charter · Kismet · 4 hours" }),
          line("SERVICE_FEE", 5_506),
        ],
        boats: [kismet({ ownerPayCents: 120_000, captainCostCents: 20_000 })],
      }),
      "2026-10-18",
      null
    );
    expect(find(c.whereItGoes, "KOS_KEEPS")).toMatchObject({
      amountCents: 3_506,
      detail: "2.4% of what the guest pays",
    });
    expect(c.lowMargin).toBe(true);
  });

  it("has no commission on KOS's own trip, and gives no broker line", () => {
    const c = card(kos1042(), "2026-11-01", null);
    expect(c.whereItGoes.some((l) => l.kind === "COMMISSION")).toBe(false);
    expect(find(c.whereItGoes, "KOS_NET").amountCents).toBe(48_808 - 4_870);
    expect(c.forBroker).toBeNull();
  });

  it("asks for a rate when the broker has none", () => {
    const c = card(kos1042(), "2026-11-01", { ...coastline, rateBps: null });
    expect(find(c.whereItGoes, "COMMISSION")).toMatchObject({
      amountCents: 0,
      detail: "No rate set",
    });
    // The broker's own line says so too, not a bare $0.00.
    expect(c.forBroker).toMatchObject({ amountCents: 0, detail: "No rate set" });
  });

  it("still calls the rate's commission an estimate once the trip is done (wave 5 locks it)", () => {
    const c = card(kos1042({ stage: "COMPLETED" }), "2026-11-10");
    expect(c.forBroker?.detail).toBe("estimate until it's locked");
    expect(find(c.whereItGoes, "COMMISSION").detail).toContain("estimate");
  });

  it("never rounds a low share up to 8% beside the warning, and gives a cancel no warning", () => {
    const low = card(
      kos1042({
        stage: "QUOTED",
        payments: [],
        lines: [line("CHARTER", 100_000)],
        costs: [],
        boats: [kismet({ ownerPayCents: 92_040, captainCostCents: null })],
      }),
      "2026-10-18",
      null
    );
    expect(low.lowMargin).toBe(true);
    expect(find(low.whereItGoes, "KOS_KEEPS")).toMatchObject({
      amountCents: 7_960,
      detail: "7.9% of what the guest pays",
    });
    const cancelled = card(
      kos1042({
        stage: "CANCELLED",
        closedAt: new Date("2026-10-25T12:00:00Z"),
        payments: [deposit],
        boats: [kismet({ ownerPayCents: 300_000, captainCostCents: null, awaitingDecision: true })],
      }),
      "2026-11-01",
      null
    );
    expect(cancelled.lowMargin).toBe(false);
    // Owner pay still to decide says so, not when it releases.
    expect(find(cancelled.whereItGoes, "OWNER")).toMatchObject({
      amountCents: -300_000,
      detail: "Decide owner pay",
    });
  });

  it("uses a recorded commission over the rate, and says when it's paid", () => {
    const c = card(
      kos1042({ stage: "COMPLETED", commissions: [{ amountCents: 9_000, status: "PAID" }] }),
      "2026-11-10"
    );
    expect(find(c.whereItGoes, "COMMISSION")).toMatchObject({
      amountCents: -9_000,
      detail: "10% of the trip price · paid",
      moves: { what: "PAID", on: null },
    });
    expect(find(c.whereItGoes, "KOS_NET").amountCents).toBe(48_808 - 9_000 - 4_870);
    expect(c.forBroker).toMatchObject({ amountCents: 9_000, detail: "paid" });
  });

  it("works a booked trip's commission out at the rate frozen on it, as an estimate", () => {
    // The row froze 15% at booking; the broker's own rate is 10% now.
    const c = card(
      kos1042({
        commissions: [
          { amountCents: 0, status: "OWED", rateBps: 1500, lockedAt: null, payableOn: null },
        ],
      }),
      "2026-11-01",
      { ...coastline, rateBps: 1500 }
    );
    expect(find(c.whereItGoes, "COMMISSION")).toMatchObject({
      amountCents: -50_071, // 15% of $3,338.08 = $500.712
      detail: "15% of the trip price · owed, payable Sun, Nov 8 by Zelle",
    });
    expect(c.forBroker).toMatchObject({
      amountCents: 50_071,
      detail: "estimate until the trip is done",
    });
  });

  it("shows the locked amount once the trip is done: no longer an estimate", () => {
    // A row from before 0099: 20% of what KOS keeps, locked at $97.62.
    const locked = {
      amountCents: 9_762,
      status: "OWED" as const,
      rateBps: 2000,
      basis: "KOS_KEEPS" as const,
      lockedAt: new Date("2026-11-07T19:00:00Z"),
      payableOn: "2026-11-08",
    };
    // A refund after the lock doesn't move it.
    const c = card(
      kos1042({
        stage: "COMPLETED",
        commissions: [locked],
        lines: [...kos1042().lines, line("CHARTER", -10_000)],
      }),
      "2026-11-08",
      { ...coastline, rateBps: 2000, basis: "KOS_KEEPS" }
    );
    expect(find(c.whereItGoes, "COMMISSION")).toMatchObject({
      amountCents: -9_762,
      detail: "20% of what KOS keeps · owed, payable Sun, Nov 8 by Zelle",
    });
    expect(c.forBroker).toMatchObject({ amountCents: 9_762, detail: "owed, payable Sun, Nov 8" });
  });

  it("works an older cancelled trip's commission out on what KOS kept, owed once locked", () => {
    const c = card(
      kos1042({
        stage: "CANCELLED",
        closedAt: new Date("2026-10-25T12:00:00Z"),
        payments: [deposit],
        boats: [kismet({ ownerPayCents: 0, captainCostCents: null })],
        commissions: [
          {
            amountCents: 0,
            status: "OWED",
            rateBps: 2000,
            basis: "KOS_KEEPS",
            lockedAt: new Date("2026-10-25T12:00:00Z"),
            payableOn: "2026-10-26",
          },
        ],
      }),
      "2026-11-01",
      { ...coastline, rateBps: 2000, basis: "KOS_KEEPS", payableOn: "2026-10-26" }
    );
    // KOS kept the $1,669.04 deposit, less the Seabob vendor's $200: 20% of $1,469.04.
    expect(c.forBroker).toMatchObject({ amountCents: 29_381, detail: "owed, payable Mon, Oct 26" });
    expect(find(c.whereItGoes, "COMMISSION").detail).toBe(
      "20% of what KOS keeps · owed, payable Mon, Oct 26 by Zelle"
    );
  });

  it("names each boat on a two-boat trip, with a dropped boat's pay still owed", () => {
    const c = card(
      kos1042({
        boats: [
          kismet(),
          kismet({
            tripBoatId: "tb2",
            boatName: "Sundance",
            ownerName: "Sundance Charters",
            captainName: null,
            captainCostCents: 10_000,
            ownerPayCents: 50_000,
            payoutMethod: "ZELLE",
            payNote: null,
            removedAt: new Date("2026-10-20T12:00:00Z"),
          }),
        ],
      })
    );
    expect(shown(c.whereItGoes.filter((l) => l.kind === "OWNER"))).toEqual([
      {
        label: "Owner gets · Bayview Marine LLC · Kismet",
        amountCents: -240_000,
        detail: "4-hour net · direct deposit · releases Sun, Nov 8",
      },
      {
        label: "Owner gets · Sundance Charters · Sundance",
        amountCents: -50_000,
        detail: "Dropped · Zelle · due Sun, Nov 8",
      },
    ]);
    expect(find(c.whereItGoes, "COSTS").detail).toBe(
      "Captain Dan Ortiz $250 · Captain $100 · Seabob vendor $200"
    );
  });

  it("says when an owner was paid, and when their pay isn't set", () => {
    const paid = card(
      kos1042({ stage: "COMPLETED", boats: [kismet({ paidOutOn: "2026-11-09" })] }),
      "2026-11-10"
    );
    expect(find(paid.whereItGoes, "OWNER")).toMatchObject({
      detail: "4-hour net · direct deposit · paid Mon, Nov 9",
      moves: { what: "PAID_OUT", on: "2026-11-09" },
    });
    const unset = card(kos1042({ boats: [kismet({ ownerPayCents: null })] }));
    expect(find(unset.whereItGoes, "OWNER")).toMatchObject({
      amountCents: 0,
      detail: "Not set",
      moves: null,
    });
  });

  it("names a vendor and trip costs, and takes tax off before KOS keeps", () => {
    const c = card(
      kos1042({
        lines: [
          ...kos1042().lines.map((l) =>
            l.kind === "ADD_ON" ? { ...l, vendor: "Seabob Miami" } : l
          ),
          line("TAX", 1_000, { label: "Sales tax" }),
        ],
        costs: [{ kind: "FUEL", amountCents: 12_050, tripBoatId: "tb1", label: "Fuel" }],
      })
    );
    expect(find(c.whereItGoes, "COSTS")).toMatchObject({
      amountCents: -57_050,
      detail: "Captain Dan Ortiz $250 · Seabob Miami $200 · Fuel $120.50",
    });
    expect(find(c.whereItGoes, "TAX").amountCents).toBe(-1_000);
    expect(find(c.whereItGoes, "KOS_KEEPS").amountCents).toBe(334_808 - 240_000 - 57_050 - 1_000);
  });

  it("counts Stripe fees on every card payment", () => {
    const c = card(
      kos1042({
        payments: [
          deposit,
          payment("p2", 166_904, {
            option: "BALANCE",
            stripeFeeCents: 4_870,
            receivedAt: new Date("2026-10-30T16:00:00Z"),
          }),
        ],
      })
    );
    expect(find(c.whereItGoes, "STRIPE_FEES")).toMatchObject({
      amountCents: -9_740,
      detail: "On 2 card payments",
    });
  });

  it("leaves Stripe fees and Captain and costs out when there are none", () => {
    const c = card(
      kos1042({
        payments: [zelleBalance],
        boats: [kismet({ captainCostCents: null })],
        lines: kos1042().lines.map((l) => ({ ...l, kosCostCents: null })),
      })
    );
    expect(c.whereItGoes.map((l) => l.kind)).toEqual([
      "GUEST_PAYS",
      "OWNER",
      "KOS_KEEPS",
      "COMMISSION",
      "KOS_NET",
    ]);
  });
});
