import type { BoardRow } from "@/features/trips/board.types";
import type { AttentionFlag } from "@/features/trips/domain/attention";
import { ATTENTION_FLAG_LABELS } from "@/features/trips/trip-presentation";
import { localDate, startOfLocalDay, type LocalDate } from "@/shared/domain/local-time";
import { BOOKED_STAGES } from "@/shared/domain/values";
import {
  cancellationOwnerShareCents,
  formatCents,
  keptCents,
  splitProportionally,
  sumCents,
  totalBeforeCreditsCents,
  tripEconomics,
  tripMoney,
  type Cents,
  type TripMoneyFacts,
} from "@/shared/money";

/**
 * The pure half of the dashboard reports: given a trip's money facts, what it
 * adds to each figure. Every amount comes from shared/money (tripMoney,
 * tripEconomics), so the desk, the board and the trip page can't disagree.
 * No database here, so the rules are tested on their own.
 */

/** "YYYY-MM" of a moment, in a time zone. */
export function monthOf(at: Date, timezone: string): string {
  return localDate(at, timezone).slice(0, 7);
}

/** The month after "YYYY-MM". */
export function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

/** The `count` months ending with `last`, oldest first. */
export function monthsEndingWith(last: string, count: number): string[] {
  const [y, m] = last.split("-").map(Number);
  const months: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const index = y * 12 + (m - 1) - back;
    months.push(`${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`);
  }
  return months;
}

/** Local midnight of the month's first day. */
export function monthStart(month: string, timezone: string): Date {
  return startOfLocalDay(`${month}-01` as LocalDate, timezone);
}

/**
 * What one trip adds to the month it sails in (rules 6.8, 15.2–15.4):
 * - booked: Reserved, Confirmed or Completed. Its booked value is the total
 *   the guest pays (gross).
 * - kosKeeps: KOS keeps (tripEconomics). A Cancelled trip counts the money
 *   KOS kept (15.3) and isn't booked. Lost and open trips add nothing.
 */
export interface SailFigures {
  booked: boolean;
  bookedCents: Cents;
  kosKeepsCents: Cents;
}

export function sailFigures(facts: TripMoneyFacts): SailFigures {
  const booked = BOOKED_STAGES.includes(facts.stage);
  if (!booked && facts.stage !== "CANCELLED")
    return { booked: false, bookedCents: 0, kosKeepsCents: 0 };
  const economics = tripEconomics(facts);
  return {
    booked,
    bookedCents: booked ? economics.grossCents : 0,
    kosKeepsCents: economics.kosKeepsCents,
  };
}

/** A booked trip's outstanding balance (tripMoney), or null when it owes nothing. */
export function outstanding(
  facts: TripMoneyFacts,
  today: LocalDate
): { balanceCents: Cents; dueDate: LocalDate | null; overdue: boolean } | null {
  if (!BOOKED_STAGES.includes(facts.stage)) return null;
  const money = tripMoney(facts, today);
  if (money.balanceCents <= 0) return null;
  return { balanceCents: money.balanceCents, dueDate: money.dueDate, overdue: money.overdue };
}

/** Overdue first, then the earliest due date (none last), then the biggest balance. */
export function byUrgency(
  a: { overdue: boolean; dueDate: LocalDate | null; balanceCents: Cents },
  b: { overdue: boolean; dueDate: LocalDate | null; balanceCents: Cents }
): number {
  if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
  if (a.dueDate !== b.dueDate) {
    if (a.dueDate === null) return 1;
    if (b.dueDate === null) return -1;
    return a.dueDate < b.dueDate ? -1 : 1;
  }
  return b.balanceCents - a.balanceCents;
}

/**
 * A trip's KOS keeps (sailFigures) shared out between its boats, for the
 * fleet leaderboard. The shares always add up to it.
 * - Each boat first gets its own part: what its own lines, owner pay,
 *   captain cost, add-on costs and the trip costs linked to it add to the
 *   KOS keeps (tripEconomics of just those, so the same costs count).
 * - The rest is shared by what each boat's own lines charge, evenly when
 *   none charge anything: the fee, a discount, tax and costs on the whole
 *   trip, a dropped boat's owner pay, and on a cancelled trip what was kept.
 * Boats still on the trip share it; a trip whose boats were all dropped
 * shares it between them all. A trip that adds nothing (open, lost)
 * gives every boat 0.
 */
export function kosKeepsByBoat(facts: TripMoneyFacts): { tripBoatId: string; cents: Cents }[] {
  const onTrip = facts.boats.filter((b) => b.removedAt === null);
  const boats = onTrip.length > 0 ? onTrip : facts.boats;
  if (boats.length === 0) return [];
  const { booked, kosKeepsCents } = sailFigures(facts);
  if (!booked && facts.stage !== "CANCELLED") {
    return boats.map((b) => ({ tripBoatId: b.tripBoatId, cents: 0 }));
  }

  const parts = boats.map((b) => {
    const lines = facts.lines.filter((l) => l.tripBoatId === b.tripBoatId);
    // With no payments, a cancelled trip's gross is 0 here: what it kept is shared below.
    const own = tripEconomics({
      ...facts,
      lines,
      boats: [b],
      costs: facts.costs.filter((c) => c.tripBoatId === b.tripBoatId),
      payments: [],
      refunds: [],
      disputes: [],
      commissions: [],
    }).kosKeepsCents;
    return { own, weight: Math.max(0, sumCents(lines.map((l) => l.amountCents))) };
  });
  const rest = kosKeepsCents - sumCents(parts.map((p) => p.own));
  const even = parts.every((p) => p.weight === 0);
  const shares = splitProportionally(
    rest,
    parts.map((p) => (even ? 1 : p.weight))
  );
  return boats.map((b, i) => ({ tripBoatId: b.tripBoatId, cents: parts[i].own + shares[i] }));
}

/** What a boat's own lines charge: the charter, cleaning, its add-ons and other lines on it. */
const BOAT_CHARGE_KINDS = new Set(["CHARTER", "CLEANING", "ADD_ON", "OTHER"]);

/**
 * One boat's figures over some trips, for the boat page's header (PORTALS
 * 9.8, "Booked this year", "KOS keeps this year"). `tripBoatIds` are the
 * boat's places on those trips.
 * - booked: what the boat's own lines charge (charter, cleaning, add-ons,
 *   other) on booked trips, before the trip's discount, fee and tax
 * - KOS keeps: the boat's share of each trip's KOS keeps (kosKeepsByBoat), a
 *   cancelled trip's kept money included, as the fleet leaderboard counts it
 * - trips: the booked ones the boat is on
 */
export function boatFigures(
  trips: readonly TripMoneyFacts[],
  tripBoatIds: ReadonlySet<string>
): { trips: number; bookedCents: Cents; kosKeepsCents: Cents } {
  let count = 0;
  const booked: Cents[] = [];
  const keeps: Cents[] = [];
  for (const facts of trips) {
    if (!facts.boats.some((b) => tripBoatIds.has(b.tripBoatId))) continue;
    if (sailFigures(facts).booked) {
      count += 1;
      for (const l of facts.lines) {
        if (l.tripBoatId && tripBoatIds.has(l.tripBoatId) && BOAT_CHARGE_KINDS.has(l.kind)) {
          booked.push(l.amountCents);
        }
      }
    }
    for (const share of kosKeepsByBoat(facts)) {
      if (tripBoatIds.has(share.tripBoatId)) keeps.push(share.cents);
    }
  }
  return { trips: count, bookedCents: sumCents(booked), kosKeepsCents: sumCents(keeps) };
}

/**
 * The owner pay staff are asked to confirm once a trip is cancelled (rule
 * 9.3, risk 15): for each boat whose pay waits on the cancellation
 * (`waiting`: its payoutHold is CANCELLED_AWAITING_DECISION), the owner's
 * share of what KOS kept, as the payouts screen suggests it. House boats and
 * boats with no owner pay have nothing to decide.
 */
export function cancellationSuggestions(
  facts: TripMoneyFacts,
  waiting: ReadonlySet<string>
): { tripBoatId: string; cents: Cents }[] {
  const totalBefore = totalBeforeCreditsCents(facts.lines);
  const kept = Math.max(0, keptCents(facts));
  return facts.boats.flatMap((b) =>
    waiting.has(b.tripBoatId) && !b.ownerIsHouse && b.ownerPayCents !== null
      ? [
          {
            tripBoatId: b.tripBoatId,
            cents: cancellationOwnerShareCents({
              ownerPayCents: b.ownerPayCents,
              totalBeforeCreditsCents: totalBefore,
              keptCents: kept,
            }),
          },
        ]
      : []
  );
}

/** "suggested $450.00", or "suggested $450.00 for Azimut 55, $0.00 for Sea Ray"; null for none. */
export function suggestedPayWords(
  suggestions: readonly { boatName: string; cents: Cents }[]
): string | null {
  if (suggestions.length === 0) return null;
  const amounts =
    suggestions.length === 1
      ? formatCents(suggestions[0].cents)
      : suggestions.map((s) => `${formatCents(s.cents)} for ${s.boatName}`).join(", ");
  return `suggested ${amounts}`;
}

/** One line of Needs attention, built from a board row's flags. */
export interface TripAttention {
  flag: AttentionFlag;
  label: string;
  href: string;
  at: Date;
  tripId: string;
}

/**
 * Each of a board row's attention flags as a Needs attention line. Its time
 * is the moment it's about: the hold's end, the due date, else the first
 * boat's start (the trip's last change when it has no boat).
 */
export function tripAttention(row: BoardRow, basePath: "/admin" | "/brokers"): TripAttention[] {
  const starts = row.boats.map((b) => b.startsAt.getTime());
  const firstStart = starts.length > 0 ? new Date(Math.min(...starts)) : null;
  const fallback = firstStart ?? row.updatedAt;
  return row.attention.map((flag) => {
    let at = fallback;
    if (flag === "HOLD_EXPIRING" && row.holdExpiresAt) at = row.holdExpiresAt;
    if (flag === "BALANCE_OVERDUE" && row.dueDate) at = startOfLocalDay(row.dueDate, row.timezone);
    return {
      flag,
      label: `${ATTENTION_FLAG_LABELS[flag]}: ${row.customerName}, ${row.tripRef}`,
      href: `${basePath}/trips/${row.tripId}`,
      at,
      tripId: row.tripId,
    };
  });
}
