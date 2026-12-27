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

/** A Confirmed $2,080.00 trip, its balance due Oct 31, read the day after by an admin. */
function trip(payments: Payment[]): TripPageVM {
  const facts: MoneyCardFacts = {
    tripId: "t1",
    stage: "CONFIRMED",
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
    stage: "CONFIRMED",
    timezone: "America/New_York",
    staff: null,
    boats: [],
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

const words = (payments: Payment[]) =>
  renderToStaticMarkup(<MoneyCard trip={trip(payments)} />)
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
