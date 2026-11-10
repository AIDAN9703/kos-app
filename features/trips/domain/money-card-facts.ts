import { autoPayoutDate } from "@/features/owner-accounts/owner-accounts.constants";
import { ownerPayState } from "@/features/owner-dashboard/owner-presentation";
import {
  adminPayoutWords,
  inSentence,
  lastPayoutStatus,
} from "@/features/owner-payouts/domain/admin-payout-words";
import { payoutDay } from "@/features/owner-payouts/domain/payout-date";
import { localDate, type LocalDate } from "@/shared/domain/local-time";
import type {
  CheckoutOption,
  LineKind,
  PayoutMethod,
  PayoutStatus,
  RateUnit,
  TripCostKind,
} from "@/shared/domain/values";
import { sumCents } from "@/shared/money/cents";
import type { MoneyCardFacts } from "@/shared/money/money-card";
import type { PayoutHold } from "@/shared/money/owner";
import type { Cents, TripMoneyFacts } from "@/shared/money/types";
import { TRIP_COST_KIND_LABELS } from "../trip-presentation";
import { DECISION_HOLDS } from "./attention";

/**
 * What the trip page's money card is built from (PORTALS 8.1): the trip's
 * money facts, with the names and dates each line says. Pure, so the words
 * ("4-hour net", "releases Sun, Nov 8", "paid Nov 9") are tested here and
 * the card (shared/money/money-card.ts) only lays them out.
 */

export interface MoneyCardSource {
  facts: TripMoneyFacts;
  timezone: string;
  now: Date;
  /** The trip's lines as stored: the label and vendor name each one. */
  lines: {
    kind: LineKind;
    amountCents: Cents;
    tripBoatId: string | null;
    kosCostCents: Cents | null;
    refundId: string | null;
    label: string;
    vendor: string | null;
  }[];
  costs: { kind: TripCostKind; amountCents: Cents; tripBoatId: string | null; label: string | null }[];
  payments: { id: string; reference: string | null; checkoutOption: CheckoutOption | null }[];
  boats: {
    tripBoatId: string;
    boatName: string;
    ownerName: string;
    captainName: string | null;
    payoutMethod: PayoutMethod | null;
    /** When a super admin released its pay (B37), while that stands; null before. */
    releasedAt: Date | null;
    /** The rate the charter came from, when owner pay is that rate's net. */
    netRate: { unit: RateUnit; quantity: number; times: number } | null;
    payoutHold: PayoutHold | null;
    /** The boat's owner payouts, any owner. */
    payouts: { amountCents: Cents; reversedCents: Cents; status: PayoutStatus; paidAt: Date | null }[];
  }[];
}

const UNIT_WORDS: Record<RateUnit, string> = { HOUR: "hour", DAY: "day", WEEK: "week" };

/** Holds under which the pay doesn't go out on its day: a dispute, or a decision to make. */
const STOPPED: readonly PayoutHold[] = ["DISPUTE_OPEN", ...DECISION_HOLDS];

/** "4-hour net", "3-day net", "4-hour net × 2": what owner pay is when it's the rate's net. */
export function netWords(rate: { unit: RateUnit; quantity: number; times: number }): string {
  const unit = UNIT_WORDS[rate.unit];
  if (rate.times > 1 && rate.quantity === 1) return `${rate.times}-${unit} net`;
  const base = `${rate.quantity}-${unit} net`;
  return rate.times > 1 ? `${base} × ${rate.times}` : base;
}

/**
 * The local day the owner was paid in full: the last PAID payout's day,
 * once the payouts that went out (less any reversed) cover the pay. Null
 * while any of it is still owed.
 */
export function paidOutOn(
  ownerPayCents: Cents | null,
  payouts: MoneyCardSource["boats"][number]["payouts"],
  timezone: string
): LocalDate | null {
  if (ownerPayCents === null || ownerPayCents <= 0) return null;
  const paid = payouts.filter((p) => p.status === "PAID");
  const net = sumCents(paid.map((p) => p.amountCents - p.reversedCents));
  if (net < ownerPayCents) return null;
  const last = paid
    .map((p) => p.paidAt)
    .filter((d): d is Date => d !== null)
    .reduce<Date | null>((max, d) => (max === null || d.getTime() > max.getTime() ? d : max), null);
  return last ? localDate(last, timezone) : null;
}

/**
 * When the owner's pay goes out (8.6): direct deposit on the daily run's day
 * once a super admin released it (autoPayoutDate: the local day after the
 * trip, or the next run once that passed), Zelle on the local day after the
 * trip. Nothing while a hold stops it, before the Release, before the owner
 * says how they're paid, or for pay recorded outside the app.
 */
export function ownerPayoutOn(i: {
  method: PayoutMethod | null;
  endsAt: Date;
  timezone: string;
  now: Date;
  hold: PayoutHold | null;
  releasedAt: Date | null;
}): LocalDate | null {
  if (i.hold !== null && STOPPED.includes(i.hold)) return null;
  if (i.method === null || i.method === "OUTSIDE_APP") return null;
  if (i.method === "ZELLE") return payoutDay(i.endsAt, i.timezone);
  if (!i.releasedAt) return null;
  return localDate(autoPayoutDate(i.endsAt, i.timezone, i.now), i.timezone);
}

/**
 * Once the trip is over, where the owner's pay stands in admin's payout
 * words (PORTALS 8.7): "held in their Stripe · releases Sun, Nov 8", "to release", "Zelle
 * due Sun, Nov 8", "payout in flight", "paid Nov 9", "payout failed". Null
 * before the trip ends (the card says the method and day), for KOS fleet,
 * with no owner pay, and while a decision holds it (the card says so
 * itself). An open dispute holds it at any time: "held: dispute".
 */
export function ownerPayoutWords(i: {
  ownerPayCents: Cents | null;
  isHouse: boolean;
  method: PayoutMethod | null;
  endsAt: Date;
  timezone: string;
  now: Date;
  hold: PayoutHold | null;
  releasedAt: Date | null;
  payouts: MoneyCardSource["boats"][number]["payouts"];
  payoutOn: LocalDate | null;
  paidOutOn: LocalDate | null;
}): string | null {
  if (i.isHouse || i.ownerPayCents === null) return null;
  if (i.hold === "DISPUTE_OPEN") return "held: dispute";
  if (i.endsAt.getTime() > i.now.getTime() || (i.hold !== null && STOPPED.includes(i.hold))) return null;
  const net = (status: PayoutStatus) =>
    sumCents(i.payouts.filter((p) => p.status === status).map((p) => p.amountCents - p.reversedCents));
  const owed = i.ownerPayCents;
  const paid = net("PAID");
  const held = net("HELD");
  const pending = net("PENDING");
  const payState = ownerPayState(
    {
      hold: i.hold,
      position: {
        owedCents: owed,
        paidCents: paid,
        heldCents: held,
        pendingCents: pending,
        unpaidCents: owed - paid,
        uncoveredCents: owed - paid - held - pending,
      },
      endsAt: i.endsAt,
    },
    i.now
  );
  const words = adminPayoutWords({
    payState,
    autoPaid: i.method === "STRIPE",
    released: i.releasedAt !== null,
    payoutOn: i.payoutOn,
    paidOn: i.paidOutOn,
    lastStatus: lastPayoutStatus(i.payouts.map((p) => ({ ...p, createdAt: null }))),
    now: i.now,
  });
  return words ? inSentence(words.text) : null;
}

/** "4 hours", "1 hour", "2.5 hours", "3 days": how long a boat is out. */
export function lengthWords(startsAt: Date, endsAt: Date): string | null {
  const hours = Math.round(((endsAt.getTime() - startsAt.getTime()) / 3_600_000) * 2) / 2;
  if (hours <= 0) return null;
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"}`;
}

/**
 * A line as the card names it (8.1): a charter says how long ("Charter ·
 * Kismet · 4 hours"), and on a one-boat trip the cleaning is just
 * "Cleaning".
 */
function lineLabel(
  l: MoneyCardSource["lines"][number],
  boats: TripMoneyFacts["boats"],
  names: MoneyCardSource["boats"]
): string | null {
  const label = l.label.trim();
  const boat = boats.find((b) => b.tripBoatId === l.tripBoatId);
  const name = names.find((b) => b.tripBoatId === l.tripBoatId)?.boatName;
  if (l.kind === "CHARTER" && boat) {
    const length = lengthWords(boat.startsAt, boat.endsAt);
    return length && !label.includes(length) ? `${label} · ${length}` : label || null;
  }
  const onTrip = boats.filter((b) => b.removedAt === null);
  if (l.kind === "CLEANING" && name && onTrip.length === 1 && label === `Cleaning · ${name}`) {
    return "Cleaning";
  }
  return label || null;
}

/** The money card's facts for one trip. */
export function moneyCardFacts(s: MoneyCardSource): MoneyCardFacts {
  const f = s.facts;
  return {
    ...f,
    lines: s.lines.map((l) => ({
      kind: l.kind,
      amountCents: l.amountCents,
      tripBoatId: l.tripBoatId,
      kosCostCents: l.kosCostCents,
      refundId: l.refundId,
      label: lineLabel(l, f.boats, s.boats),
      vendor: l.vendor?.trim() || null,
    })),
    costs: s.costs.map((c) => ({
      kind: c.kind,
      amountCents: c.amountCents,
      tripBoatId: c.tripBoatId,
      label: c.label?.trim() || TRIP_COST_KIND_LABELS[c.kind],
    })),
    payments: f.payments.map((p) => {
      const extra = s.payments.find((x) => x.id === p.id);
      return { ...p, reference: extra?.reference ?? null, option: extra?.checkoutOption ?? null };
    }),
    boats: f.boats.map((b) => {
      const extra = s.boats.find((x) => x.tripBoatId === b.tripBoatId);
      const done = paidOutOn(b.ownerPayCents, extra?.payouts ?? [], s.timezone);
      const payoutOn =
        done === null && b.ownerPayCents !== null && !b.ownerIsHouse
          ? ownerPayoutOn({
              method: extra?.payoutMethod ?? null,
              endsAt: b.endsAt,
              timezone: s.timezone,
              now: s.now,
              hold: extra?.payoutHold ?? null,
              releasedAt: extra?.releasedAt ?? null,
            })
          : null;
      return {
        ...b,
        boatName: extra?.boatName ?? "",
        ownerName: extra?.ownerName ?? "",
        captainName: extra?.captainName ?? null,
        payoutMethod: extra?.payoutMethod ?? null,
        payNote: extra?.netRate ? netWords(extra.netRate) : null,
        awaitingDecision:
          !b.ownerIsHouse && extra?.payoutHold != null && DECISION_HOLDS.includes(extra.payoutHold),
        paidOutOn: done,
        payoutOn,
        payoutWords: ownerPayoutWords({
          ownerPayCents: b.ownerPayCents,
          isHouse: b.ownerIsHouse,
          method: extra?.payoutMethod ?? null,
          endsAt: b.endsAt,
          timezone: s.timezone,
          now: s.now,
          hold: extra?.payoutHold ?? null,
          releasedAt: extra?.releasedAt ?? null,
          payouts: extra?.payouts ?? [],
          payoutOn,
          paidOutOn: done,
        }),
      };
    }),
  };
}
