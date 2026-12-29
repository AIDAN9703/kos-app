import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { moneyCard, tripMoney, type MoneyCardFacts } from "@/shared/money";
import type { TripPageVM } from "../../trip-page.types";

vi.mock("../../trip.actions", () => ({}));
vi.mock("./TripDialogs", () => ({ useTripDialogs: () => vi.fn() }));
vi.mock("./TripEditing", () => ({
  useTripEditing: () => ({ priceOpen: false, openPrice: vi.fn() }),
}));
vi.mock("./TripRunner", () => ({ useTripRunner: () => vi.fn() }));

const { MoneyCard } = await import("./MoneyCard");

type Payment = MoneyCardFacts["payments"][number];

const TODAY = "2026-11-01";
const deposit: Payment = {
  id: "p1",
  amountCents: 104_000,
  state: "SUCCEEDED",
  method: "CARD",
  receivedAt: new Date("2026-10-19T18:00:00Z"),
  stripeFeeCents: null,
  reference: null,
  option: "DEPOSIT",
};
/** The balance by bank debit, submitted and still clearing. */
const clearingBalance: Payment = {
  id: "p2",
  amountCents: 104_000,
  state: "PROCESSING",
  method: "BANK_DEBIT",
  receivedAt: null,
  stripeFeeCents: null,
  reference: null,
  option: "BALANCE",
};

/** A $2,080.00 trip (Confirmed unless said), its balance due Oct 31, read the day after by an admin. */
function trip(payments: Payment[], stage: MoneyCardFacts["stage"] = "CONFIRMED"): TripPageVM {
  const facts: MoneyCardFacts = {
    tripId: "t1",
    stage,
    serviceFeeBps: 399,
    closedAt: null,
    lines: [
      {
        kind: "CHARTER",
        amountCents: 208_000,
        tripBoatId: "tb1",
        kosCostCents: null,
        refundId: null,
        label: "Charter · Kismet · 4 hours",
        vendor: null,
      },
    ],
    payments,
    refunds: [],
    disputes: [],
    boats: [],
    costs: [],
    commissions: [],
    schedule: {
      depositBps: 5000,
      balanceDueDays: 7,
      balanceDueOn: null,
      firstStartLocalDate: "2026-11-07",
      payLater: false,
    },
  };
  const card = moneyCard({ facts, today: TODAY, broker: null });
  return {
    tripId: "t1",
    stage,
    timezone: "America/New_York",
    staff: null,
    boats: [{ tripBoatId: "tb1", removedAt: null }],
    lines: facts.lines,
    offer: null,
    hold: null,
    payLaterReason: null,
    money: tripMoney(facts, TODAY),
    card: { guest: card.guest, whereItGoes: [], forBroker: null, lowMargin: false },
    payments: payments.map((p) => ({ ...p, stripeUrl: null, refunds: [], disputes: [] })),
    customer: { name: "Maria Lopez", email: "maria@example.com", phone: null, smsConsent: false },
    terms: { quoteHoldHours: 48 },
    viewer: {
      userId: "u1",
      basePath: "/admin/trips",
      canEdit: true,
      canRecordPayments: true,
      canRefund: true,
      canSeeEconomics: true,
      canSetOwnerPay: true,
    },
  } as unknown as TripPageVM;
}

const words = (payments: Payment[], stage?: MoneyCardFacts["stage"]) =>
  renderToStaticMarkup(<MoneyCard trip={trip(payments, stage)} />)
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

describe("the trip page's money card", () => {
  it("asks for an overdue balance and offers the pay link", () => {
    const text = words([deposit]);
    expect(text).toContain("Balance due · Overdue, was due Sat, Oct 31 $1,040.00");
    expect(text).toContain("Email Maria the pay link now");
  });

  it("shows a bank payment that covers the balance as clearing: nothing due, no pay link", () => {
    const text = words([deposit, clearingBalance]);
    expect(text).toContain("Balance · bank debit · clearing Not received yet −$1,040.00");
    expect(text).toContain(
      "Balance clearing · A bank payment covers it · nothing to collect $1,040.00"
    );
    expect(text).not.toContain("Balance due");
    expect(text).not.toContain("Overdue");
    expect(text).not.toContain("pay link");
  });

  it("offers no pay link while a bank payment covers part of the balance: nothing can be paid online yet", () => {
    // $500.00 of the $1,040.00 balance is on its way; the rest is collected by hand or once it lands.
    const text = words([deposit, { ...clearingBalance, amountCents: 50_000 }]);
    expect(text).toContain("$500.00 clearing · $540.00 to collect");
    expect(text).not.toContain("pay link");
  });

  it("offers a Quoted trip's quote again, but not while a bank payment is clearing", () => {
    expect(words([], "QUOTED")).toContain("Send the quote again");
    // The deposit by bank debit, submitted and still clearing: the send would be refused.
    const text = words([{ ...clearingBalance, id: "p1", option: "DEPOSIT" }], "QUOTED");
    expect(text).toContain("Deposit · bank debit · clearing Not received yet −$1,040.00");
    expect(text).toContain("Left to pay · $1,040.00 clearing $2,080.00");
    expect(text).not.toContain("Send the quote again");
    expect(text).not.toContain("Send to Maria");
  });

  it("colors the box gold only while there's money to collect", () => {
    const box = (payments: Payment[]) =>
      renderToStaticMarkup(<MoneyCard trip={trip(payments)} />).match(
        /<div class="([^"]*)"><span class="min-w-0 text-sm">/
      )?.[1];
    expect(box([deposit])).toContain("bg-primary-soft");
    expect(box([deposit, clearingBalance])).toContain("bg-glass-inset");
    expect(box([deposit, clearingBalance])).not.toContain("bg-primary-soft");
  });
});
