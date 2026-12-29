import { formatInTimeZone } from "date-fns-tz";
import { localDate, TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import {
  BOOKED_STAGES,
  type CheckoutOption,
  type CommissionBasis,
  type PayoutMethod,
} from "@/shared/domain/values";
import { formatBps, formatCents, percentOf, sumCents } from "./cents";
import { rateWords } from "./commission";
import { lowMargin } from "./margin";
import { paymentMethodWords, payoutMethodWords } from "./method-words";
import { GUEST_LINE_LABELS } from "./receipt";
import { tripEconomics, type TripEconomics } from "./revenue";
import { balanceIsClearing } from "./schedule";
import { tripMoney, type TripMoney } from "./trip-money";
import type {
  BoatMoneyFact,
  Bps,
  Cents,
  CostFact,
  LineFact,
  PaymentFact,
  TripMoneyFacts,
} from "./types";

/**
 * The money card (PORTALS 8.1–8.3): a trip's money top to bottom in one
 * card. Guest pays, with its lines, the total, each payment (one still
 * clearing too, greyed: it isn't money yet) and what's left;
 * then, for admins, where it goes: guest pays, owner gets (per boat),
 * captain and costs, KOS keeps, the broker commission, Stripe fees and KOS
 * net. Every line says when its money moves. The figures come from tripMoney
 * and tripEconomics, so the card agrees with every other screen.
 */

/** A trip's money facts with what the card names things by. Every money rule reads it as is. */
export interface MoneyCardFacts extends TripMoneyFacts {
  lines: (LineFact & {
    /** trip_line.label; null names the line by its kind. */
    label: string | null;
    /** Who an add-on's KOS cost is paid to; null names it "{label} vendor". */
    vendor: string | null;
  })[];
  costs: (CostFact & {
    /** What the cost is, as staff read it: its label, else its kind ("Fuel"). */
    label: string;
  })[];
  payments: (PaymentFact & {
    reference: string | null;
    /** What a Stripe checkout paid for; null for money recorded by hand. */
    option: CheckoutOption | null;
  })[];
  boats: (BoatMoneyFact & {
    boatName: string;
    ownerName: string;
    captainName: string | null;
    /** How the owner is paid; null when it isn't set up. */
    payoutMethod: PayoutMethod | null;
    /** What owner pay is, in words ("4-hour net"); null leaves it out. */
    payNote: string | null;
    /** The local day the pay goes out (payoutDay), or null. */
    payoutOn: LocalDate | null;
    /** The local day it was paid out, once it was. */
    paidOutOn: LocalDate | null;
    /**
     * After the trip, where the pay stands in admin's payout words (PORTALS
     * 8.7, "held in their Stripe · releases Sun, Nov 8"); null says the
     * method and day instead.
     */
    payoutWords?: string | null;
    /** The pay waits on a staff decision (a cancel, a dropped boat, a refund before the trip). */
    awaitingDecision?: boolean;
  })[];
}

/** The broker who earns the trip's commission: the outside broker it's assigned to. */
export interface MoneyCardBroker {
  name: string;
  /** The rate on this trip; null when none is set. */
  rateBps: Bps | null;
  /** What the rate is a share of: the trip price, or KOS keeps on a row from before 0099. */
  basis: CommissionBasis;
  /** The local day the commission is payable (the day after the trip), or null. */
  payableOn: LocalDate | null;
}

interface MoneyCardInput {
  facts: MoneyCardFacts;
  /** The region-local day the card is read on. */
  today: LocalDate;
  /** The broker; null when the trip is KOS's. */
  broker: MoneyCardBroker | null;
}

/** When a line's money moves. */
interface MoneyMove {
  what:
    | "RECEIVED"
    | "REFUNDED"
    | "CHARGED_BACK"
    | "CLEARING"
    | "DUE"
    | "OVERDUE"
    | "RELEASES"
    | "PAID_OUT"
    | "PAYABLE"
    | "PAID";
  on: LocalDate | null;
}

type MoneyCardLineKind =
  | "LINE"
  | "TOTAL"
  | "PAYMENT"
  | "CLEARING"
  | "REFUND"
  | "CHARGEBACK"
  | "LEFT"
  | "GUEST_PAYS"
  | "OWNER"
  | "COSTS"
  | "TAX"
  | "KOS_KEEPS"
  | "COMMISSION"
  | "STRIPE_FEES"
  | "KOS_NET";

export interface MoneyCardLine {
  /** Stable within the card, for React keys. */
  key: string;
  kind: MoneyCardLineKind;
  label: string;
  /** Signed as the card shows it: payments and money going out are below 0. */
  amountCents: Cents;
  /** The line under the label, its parts joined by " · ": why, and when the money moves. */
  detail: string | null;
  moves: MoneyMove | null;
  /** A total or a bottom line. */
  strong: boolean;
  /** The payment a PAYMENT or CLEARING line is (its ⋯ Refund, Correct, Open in Stripe). */
  paymentId: string | null;
  /** The trip boat an OWNER line pays for (its Owner gets dialog). */
  tripBoatId: string | null;
}

export interface MoneyCard {
  guest: MoneyCardLine[];
  /** Admins only (8.3). Empty for a Lost trip: nothing moved. */
  whereItGoes: MoneyCardLine[];
  /** The broker's one line in place of Where it goes; null on KOS's own trip. */
  forBroker: MoneyCardLine | null;
  /** KOS keeps is under 8% of what the guest pays (8.5): the amber line shows. */
  lowMargin: boolean;
}

type PaymentName = "Deposit" | "Balance" | "Payment";
/** What a checkout paid for, as the card names the payment. */
const NAME_BY_OPTION: Record<CheckoutOption, PaymentName> = {
  DEPOSIT: "Deposit",
  BALANCE: "Balance",
  FULL: "Payment",
};
type Named = { payment: MoneyCardFacts["payments"][number]; name: PaymentName; shownCents: Cents };
type Boat = MoneyCardFacts["boats"][number];

/** The parts that are there, joined by " · ". */
const words = (parts: readonly (string | null | false | undefined)[]): string =>
  parts.filter((p): p is string => typeof p === "string" && p !== "").join(" · ");
const detailOf = (parts: readonly (string | null | false | undefined)[]): string | null =>
  words(parts) || null;

/** A calendar date in a date-fns pattern, at noon UTC so no zone can shift it. */
function dateLabel(d: LocalDate, pattern: string): string {
  const [y, m, day] = d.split("-").map(Number);
  return formatInTimeZone(new Date(Date.UTC(y, m - 1, day, 12)), "UTC", pattern);
}
/** The day as the trip pages say it: the year only when it isn't the year the card is read in. */
const sameYear = (d: LocalDate, today: LocalDate) => d.slice(0, 4) === today.slice(0, 4);
/** "Sat, Oct 31", or "Fri, Jan 1, 2027" in another year. */
const dayLabel = (d: LocalDate, today: LocalDate) =>
  dateLabel(d, sameYear(d, today) ? "EEE, MMM d" : "EEE, MMM d, yyyy");
/** "Oct 19", or "Dec 19, 2025" in another year: when a payment came in. */
const shortDay = (d: LocalDate, today: LocalDate) =>
  dateLabel(d, sameYear(d, today) ? "MMM d" : "MMM d, yyyy");
/** The day money moved: the team's, as Financials and the bank count it, wherever the trip is. */
const moneyDay = (at: Date): LocalDate => localDate(at, TEAM_TIMEZONE);
/** Money going out, as the card signs it (never -0). */
const outgoing = (cents: Cents): Cents => 0 - cents;
/** "$250", "$12.50". */
const brief = (cents: Cents) => formatCents(cents, { showZeroCents: false });

function line(
  l: Pick<MoneyCardLine, "key" | "kind" | "label" | "amountCents"> & Partial<MoneyCardLine>
): MoneyCardLine {
  return { detail: null, moves: null, strong: false, paymentId: null, tripBoatId: null, ...l };
}

/**
 * The guest's payments as the card names them, oldest first: what a checkout
 * paid for, else by order. The first payment of exactly the deposit is the
 * Deposit, a later one that brings the paid total up to the trip's total is
 * the Balance, and any other is a Payment. A payment corrected away (entered
 * by mistake) isn't shown; one corrected in part shows what's left of it.
 */
function namedPayments(f: MoneyCardFacts, money: TripMoney): Named[] {
  const corrected = (id: string) =>
    sumCents(
      f.refunds
        .filter((r) => r.paymentId === id && r.kind === "CORRECTION" && r.status === "SUCCEEDED")
        .map((r) => r.amountCents)
    );
  const time = (p: { receivedAt: Date | null }) => p.receivedAt?.getTime() ?? Infinity;
  const received = f.payments
    .filter((p) => p.state === "SUCCEEDED")
    .map((p) => ({ payment: p, shownCents: p.amountCents - corrected(p.id) }))
    .filter((p) => p.shownCents > 0)
    .sort((a, b) => time(a.payment) - time(b.payment) || a.payment.id.localeCompare(b.payment.id));
  let before = 0;
  return received.map(({ payment, shownCents }) => {
    const byOrder: PaymentName =
      before === 0 && shownCents === money.depositCents && money.depositCents < money.totalCents
        ? "Deposit"
        : before > 0 && before + shownCents >= money.totalCents
          ? "Balance"
          : "Payment";
    before += shownCents;
    return { payment, name: payment.option ? NAME_BY_OPTION[payment.option] : byOrder, shownCents };
  });
}

function guestSection(
  i: MoneyCardInput,
  money: TripMoney,
  named: readonly Named[]
): MoneyCardLine[] {
  const f = i.facts;
  const out: MoneyCardLine[] = f.lines.map((l, index) =>
    line({
      key: `line-${index}`,
      kind: "LINE",
      label:
        l.kind === "SERVICE_FEE"
          ? `${GUEST_LINE_LABELS.SERVICE_FEE} ${formatBps(f.serviceFeeBps)}`
          : (l.label ?? GUEST_LINE_LABELS[l.kind]),
      amountCents: l.amountCents,
    })
  );
  out.push(
    line({
      key: "total",
      kind: "TOTAL",
      label: "Total",
      amountCents: money.totalCents,
      strong: true,
    })
  );

  const methodOf = (paymentId: string): string | null => {
    const method = f.payments.find((p) => p.id === paymentId)?.method;
    return method ? paymentMethodWords(method) : null;
  };
  const dated: { at: number; line: MoneyCardLine }[] = [];
  for (const n of named) {
    const on = n.payment.receivedAt ? moneyDay(n.payment.receivedAt) : null;
    dated.push({
      at: n.payment.receivedAt?.getTime() ?? Infinity,
      line: line({
        key: `payment-${n.payment.id}`,
        kind: "PAYMENT",
        label: words([
          n.name,
          methodOf(n.payment.id),
          on && shortDay(on, i.today),
          n.payment.reference && `ref ${n.payment.reference}`,
        ]),
        amountCents: outgoing(n.shownCents),
        detail:
          n.name === "Deposit"
            ? formatBps(f.schedule.depositBps)
            : n.name === "Balance" && money.dueDate
              ? `Was due ${dayLabel(money.dueDate, i.today)}`
              : null,
        moves: { what: "RECEIVED", on },
        paymentId: n.payment.id,
      }),
    });
  }
  for (const r of f.refunds) {
    if (r.kind !== "REFUND" || r.status !== "SUCCEEDED") continue;
    const at = r.refundedAt ?? r.createdAt;
    const on = moneyDay(at);
    dated.push({
      at: at.getTime(),
      line: line({
        key: `refund-${r.id}`,
        kind: "REFUND",
        label: words(["Refund", methodOf(r.paymentId), shortDay(on, i.today)]),
        amountCents: r.amountCents,
        moves: { what: "REFUNDED", on },
      }),
    });
  }
  for (const d of f.disputes) {
    if (d.status !== "LOST") continue;
    const on = d.closedAt ? moneyDay(d.closedAt) : null;
    dated.push({
      at: d.closedAt?.getTime() ?? Infinity,
      line: line({
        key: `chargeback-${d.id}`,
        kind: "CHARGEBACK",
        label: words(["Chargeback", methodOf(d.paymentId), on && shortDay(on, i.today)]),
        amountCents: d.amountCents,
        detail: "The guest's bank took it back",
        moves: { what: "CHARGED_BACK", on },
      }),
    });
  }
  out.push(...dated.sort((a, b) => a.at - b.at).map((d) => d.line));
  out.push(...clearingLines(f));
  out.push(leftLine(f, money, i.today));
  return out;
}

/**
 * A bank payment still clearing, under the payments received: staff see that
 * the guest has paid and that the money isn't in yet. It's no part of what's
 * left (the total less the payments received).
 */
function clearingLines(f: MoneyCardFacts): MoneyCardLine[] {
  return f.payments
    .filter((p) => p.state === "PROCESSING")
    .map((p) =>
      line({
        key: `clearing-${p.id}`,
        kind: "CLEARING",
        label: words([
          p.option ? NAME_BY_OPTION[p.option] : "Payment",
          p.method && paymentMethodWords(p.method),
          "clearing",
        ]),
        amountCents: outgoing(p.amountCents),
        detail: "Not received yet",
        moves: { what: "CLEARING", on: null },
        paymentId: p.id,
      })
    );
}

/** The guest section's last line: what's left to pay, a refund due, or what was kept. */
function leftLine(f: MoneyCardFacts, money: TripMoney, today: LocalDate): MoneyCardLine {
  const pendingRefunds = sumCents(
    f.refunds.filter((r) => r.kind === "REFUND" && r.status === "PENDING").map((r) => r.amountCents)
  );
  const clearing = money.clearingCents > 0 && `${formatCents(money.clearingCents)} clearing`;
  const pending = pendingRefunds > 0 && `${formatCents(pendingRefunds)} refund pending`;
  const aside = [clearing, pending];
  // More is clearing than is left to pay: the rest goes back to the guest once the bank delivers it.
  const overCents = money.clearingCents - money.balanceCents;
  const toRefund = overCents > 0 && `${formatCents(overCents)} to refund if it lands`;
  const left = (l: Pick<MoneyCardLine, "label" | "amountCents"> & Partial<MoneyCardLine>) =>
    line({ key: "left", kind: "LEFT", strong: true, ...l });

  if (f.stage === "LOST" || f.stage === "CANCELLED") {
    // A refund on its way back (a card one Stripe hasn't confirmed, a Zelle not sent yet) isn't kept.
    return left({
      label: "Kept",
      amountCents: money.paidCents - pendingRefunds,
      detail: detailOf(aside),
    });
  }
  if (money.refundDueCents > 0) {
    return left({
      label: "Refund due",
      amountCents: money.refundDueCents,
      // Already past its total: all of what's clearing goes back too.
      detail: detailOf([
        "Paid more than the total",
        clearing,
        toRefund && `${toRefund} too`,
        pending,
      ]),
    });
  }
  if (money.balanceCents <= 0) {
    return left({
      label: "Left to pay",
      amountCents: 0,
      detail: detailOf([money.totalCents > 0 && "Paid in full", clearing, toRefund, pending]),
    });
  }
  if (balanceIsClearing(money)) {
    // The guest has paid and the bank hasn't delivered: nothing to collect, no due date, never overdue.
    return left({
      label: "Balance clearing",
      amountCents: money.balanceCents,
      detail: detailOf(["A bank payment covers it", "nothing to collect", toRefund, pending]),
      moves: { what: "CLEARING", on: null },
    });
  }
  const due = money.dueDate;
  if (BOOKED_STAGES.includes(f.stage)) {
    const when = f.schedule.payLater
      ? "Pay later"
      : due && (money.overdue ? `Overdue, was due ${dayLabel(due, today)}` : dayLabel(due, today));
    // The amount stays the whole balance, the figure every list and email uses:
    // beside the money clearing for part of it, what can be collected now.
    const toCollect =
      money.clearingCents > 0 &&
      `${formatCents(money.balanceCents - money.clearingCents)} to collect`;
    return left({
      label: "Balance due",
      amountCents: money.balanceCents,
      detail: detailOf([when, clearing, toCollect, pending]),
      moves: f.schedule.payLater ? null : { what: money.overdue ? "OVERDUE" : "DUE", on: due },
    });
  }
  const deposit = money.options.find((o) => o.option === "DEPOSIT");
  // A quote says only what's clearing: nothing more is asked for until that payment lands.
  return left({
    label: "Left to pay",
    amountCents: money.balanceCents,
    detail: detailOf([
      deposit && `A ${formatCents(deposit.amountCents)} deposit reserves it`,
      ...aside,
    ]),
    moves: { what: "DUE", on: due },
  });
}

/** One boat's Owner gets line. KOS fleet keeps its share (8.4); a dropped boat's pay is still owed. */
function ownerLine(b: Boat, manyBoats: boolean, today: LocalDate): MoneyCardLine {
  const base = {
    key: `owner-${b.tripBoatId}`,
    kind: "OWNER" as const,
    label: words(["Owner gets", b.ownerName, manyBoats && b.boatName]),
    tripBoatId: b.tripBoatId,
  };
  if (b.ownerIsHouse) return line({ ...base, amountCents: 0, detail: "Kept by KOS" });
  const dropped = b.removedAt !== null && "Dropped";
  if (b.ownerPayCents === null) {
    return line({ ...base, amountCents: 0, detail: detailOf([dropped, "Not set"]) });
  }
  const method = b.payoutMethod;
  const when =
    b.payoutWords ??
    (b.paidOutOn
      ? `paid ${dayLabel(b.paidOutOn, today)}`
      : b.payoutOn && method !== "OUTSIDE_APP"
        ? `${method === "ZELLE" ? "due" : "releases"} ${dayLabel(b.payoutOn, today)}`
        : null);
  if (b.awaitingDecision) {
    return line({
      ...base,
      amountCents: outgoing(b.ownerPayCents),
      detail: detailOf([dropped, "Decide owner pay"]),
    });
  }
  // "Zelle due Sun, Nov 8" names the method itself.
  const how = method && !when?.startsWith("Zelle") ? payoutMethodWords(method) : null;
  return line({
    ...base,
    amountCents: outgoing(b.ownerPayCents),
    detail: detailOf([dropped, b.payNote, how, when]),
    moves: b.paidOutOn
      ? { what: "PAID_OUT", on: b.paidOutOn }
      : b.payoutOn
        ? { what: "RELEASES", on: b.payoutOn }
        : null,
  });
}

/** Who the captain and costs line pays: "Captain Dan Ortiz $250 · Seabob vendor $200 · Fuel $120". */
function costsDetail(f: MoneyCardFacts): string | null {
  return detailOf([
    ...f.boats
      .filter((b) => (b.captainCostCents ?? 0) > 0)
      .map(
        (b) =>
          `${b.captainName ? `Captain ${b.captainName}` : "Captain"} ${brief(b.captainCostCents ?? 0)}`
      ),
    ...f.lines
      .filter((l) => (l.kosCostCents ?? 0) > 0)
      .map(
        (l) =>
          `${l.vendor ?? `${l.label ?? GUEST_LINE_LABELS[l.kind]} vendor`} ${brief(l.kosCostCents ?? 0)}`
      ),
    ...f.costs.filter((c) => c.amountCents > 0).map((c) => `${c.label} ${brief(c.amountCents)}`),
  ]);
}

/** Which payments Stripe charged a fee on: "On the card deposit", "On 2 card payments". */
function feesDetail(named: readonly Named[]): string | null {
  const charged = named.filter((n) => (n.payment.stripeFeeCents ?? 0) > 0);
  if (charged.length === 0) return null;
  const methods = [...new Set(charged.map((n) => n.payment.method))];
  const method = methods.length === 1 && methods[0] ? `${paymentMethodWords(methods[0])} ` : "";
  return charged.length === 1
    ? `On the ${method}${charged[0].name.toLowerCase()}`
    : `On ${charged.length} ${method}payments`;
}

/**
 * The commission line (8.2, open question 4): only the broker the trip is
 * assigned to earns. Owed once the trip is booked, payable the day after
 * it's done, by Zelle. None on KOS's own trip.
 */
function commissionLine(i: MoneyCardInput, econ: TripEconomics): MoneyCardLine | null {
  const f = i.facts;
  const b = i.broker;
  const live = f.commissions.filter((c) => c.status !== "CANCELLED");
  if (!b && live.length === 0) return null;
  const rate = b?.rateBps ?? null;
  const base = {
    key: "commission",
    kind: "COMMISSION" as const,
    label: words(["Broker commission", b?.name ?? null]),
    amountCents: outgoing(econ.commissionCents),
  };
  if (rate === null && live.length === 0) {
    return line({ ...base, detail: "No rate set" });
  }
  // Locked when the trip is done; a Completed trip still reads "estimate" only before that.
  const estimate = econ.commissionEstimated && f.stage === "COMPLETED" && "estimate";
  const paid = live.length > 0 && live.every((c) => c.status === "PAID");
  const owed = !paid && (BOOKED_STAGES.includes(f.stage) || f.stage === "CANCELLED");
  const payable = [b?.payableOn && dayLabel(b.payableOn, i.today), b && "by Zelle"]
    .filter(Boolean)
    .join(" ");
  const status = paid
    ? "paid"
    : !owed
      ? "owed once booked"
      : payable
        ? `owed, payable ${payable}`
        : "owed";
  return line({
    ...base,
    detail: detailOf([rate !== null && rateWords(rate, b?.basis), estimate, status]),
    moves: paid
      ? { what: "PAID", on: null }
      : owed
        ? { what: "PAYABLE", on: b?.payableOn ?? null }
        : null,
  });
}

/**
 * The broker's own line (8.3): an estimate until the trip is done, then the
 * locked amount, owed until it's paid; a Lost trip pays none.
 */
function brokerCommissionDetail(
  i: MoneyCardInput,
  econ: TripEconomics,
  open: boolean
): string | null {
  const f = i.facts;
  const live = f.commissions.filter((c) => c.status !== "CANCELLED");
  if (i.broker?.rateBps === null && live.length === 0) return "No rate set";
  if (f.stage === "LOST") return null;
  if (econ.commissionEstimated) {
    return open
      ? "estimate until the trip is done"
      : f.stage === "COMPLETED"
        ? "estimate until it's locked"
        : null;
  }
  if (live.length > 0 && live.every((c) => c.status === "PAID")) return "paid";
  const payableOn = i.broker?.payableOn ?? null;
  return payableOn ? `owed, payable ${dayLabel(payableOn, i.today)}` : "owed";
}

/** The money card's lines for one trip (PORTALS 8.1). */
export function moneyCard(i: MoneyCardInput): MoneyCard {
  const f = i.facts;
  const money = tripMoney(f, i.today);
  const econ = tripEconomics(f, { brokerRateBps: i.broker?.rateBps ?? null });
  const named = namedPayments(f, money);
  const guest = guestSection(i, money, named);
  const open = f.stage !== "COMPLETED" && f.stage !== "CANCELLED" && f.stage !== "LOST";
  const forBroker = i.broker
    ? line({
        key: "your-commission",
        kind: "COMMISSION",
        label: "Your commission",
        amountCents: econ.commissionCents,
        detail: brokerCommissionDetail(i, econ, open),
      })
    : null;

  if (f.stage === "LOST") return { guest, whereItGoes: [], forBroker, lowMargin: false };

  const costsCents = econ.captainCostCents + econ.addOnCostCents + econ.tripCostCents;
  // The 8% warning (8.5) is for a trip still to sail or sailed; a cancel's kept money isn't a margin.
  const low = f.stage !== "CANCELLED" && lowMargin(econ.grossCents, econ.kosKeepsCents);
  // Beside the warning the share never rounds up to "8%": 7.96% reads "7.9%".
  const share = low
    ? flooredPercent(econ.kosKeepsCents, econ.grossCents)
    : percentOf(econ.kosKeepsCents, econ.grossCents);
  const where: MoneyCardLine[] = [
    line({
      key: "guest-pays",
      kind: "GUEST_PAYS",
      label: "Guest pays",
      amountCents: econ.grossCents,
      detail: f.stage === "CANCELLED" ? "What was kept after the cancellation" : null,
    }),
    ...f.boats.map((b) => ownerLine(b, f.boats.length > 1, i.today)),
  ];
  if (costsCents !== 0) {
    where.push(
      line({
        key: "costs",
        kind: "COSTS",
        label: "Captain and costs",
        amountCents: outgoing(costsCents),
        detail: costsDetail(f),
      })
    );
  }
  if (econ.taxCents !== 0) {
    where.push(
      line({ key: "tax", kind: "TAX", label: "Tax", amountCents: outgoing(econ.taxCents) })
    );
  }
  where.push(
    line({
      key: "kos-keeps",
      kind: "KOS_KEEPS",
      label: "KOS keeps",
      amountCents: econ.kosKeepsCents,
      detail: share && `${share} of what the guest pays`,
      strong: true,
    })
  );
  const commission = commissionLine(i, econ);
  if (commission) where.push(commission);
  if (econ.stripeFeesCents !== 0) {
    where.push(
      line({
        key: "stripe-fees",
        kind: "STRIPE_FEES",
        label: "Stripe fees",
        amountCents: outgoing(econ.stripeFeesCents),
        detail: feesDetail(named),
      })
    );
  }
  where.push(
    line({
      key: "kos-net",
      kind: "KOS_NET",
      label: "KOS net",
      amountCents: econ.kosNetCents,
      strong: true,
    })
  );

  return {
    guest,
    whereItGoes: where,
    forBroker,
    lowMargin: low,
  };
}

/** A share in tenths of a percent, rounded down: "7.9%". Null with nothing to share. */
function flooredPercent(part: number, whole: number): string | null {
  if (whole <= 0) return null;
  const tenths = Math.floor((part * 1000) / whole);
  return `${(tenths / 10).toFixed(1).replace(/\.0$/, "")}%`;
}
