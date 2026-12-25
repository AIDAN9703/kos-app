import { eq, inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats, tripBoats, tripFigures, trips } from "@/database/schema";
import { commissionLines, earnedByBroker } from "@/features/commissions/domain/commission-lines";
import {
  getBrokerNames,
  listCommissionLines,
} from "@/features/commissions/queries/commissions.reads";
import { ownerBalances } from "@/features/owner-payouts/queries/payouts.reads";
import { listRegionChoices } from "@/features/settings/queries/regions.reads";
import type { RegionChoice } from "@/features/settings/settings.types";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { teamToday, type LocalMonth } from "@/shared/domain/local-time";
import { parsePeriod, periodRange, type Period, type PeriodPick } from "@/shared/domain/period";
import { BOOKED_STAGES, type RegionId } from "@/shared/domain/values";
import {
  companyFigures,
  sentToOwnersCents,
  sumCents,
  type Cents,
  type CompanyFigures,
} from "@/shared/money";
import { kosKeepsByBoat } from "../domain/boat-keeps";
import {
  brokerRows,
  instantsOf,
  onHandCents,
  periodRegions,
  type PeriodParams,
} from "../domain/financials";
import type { BrokerRowVM, HeldNowVM } from "../money.types";
import {
  companyEntrySums,
  listCompanyRecurrings,
  type CompanyRecurringListRow,
} from "./company-entries.reads";
import {
  balancesOwed,
  commissionsPaidByBroker,
  sailing,
  unsailedMoney,
  type SailScope,
} from "./finance.reads";
import { ownerPayFacts } from "./money.reads";

/**
 * The reads Financials and the dashboard share, each built from the finance
 * reads once so the two pages print the same figures: the period a link
 * asks for, what's held right now, commission by broker, the company's take
 * and the boats by what KOS keeps. Not access-checked: the doors decide who may see them.
 */

/** The period and region a link picked, as each read takes it. */
export interface FinancialsScope {
  pick: PeriodPick;
  range: Period;
  /** Every region, on or off, in order (the CSV names them). */
  regions: { id: RegionId; name: string }[];
  /** The regions to pick from (periodRegions): only when there's more than one. */
  regionChoices: { id: RegionId; name: string }[];
  regionId: RegionId | null;
  /** The trips sailing in the period (and region). */
  scope: SailScope;
  /** The period's instants on the team's calendar, for what counts by when it happened. */
  instants: { from?: Date; before?: Date; regionId?: RegionId };
}

/** The regions the trips sailing in the period are in. */
async function regionsSailing(q: Queryable, range: Period): Promise<Set<RegionId>> {
  const rows = await q
    .selectDistinct({ id: trips.regionId })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(sailing(range));
  return new Set(rows.flatMap((r) => (r.id === null ? [] : [r.id])));
}

/** A bad period is this month, and a region counts only when it's one of several to pick from. */
export async function financialsScope(
  q: Queryable,
  params: PeriodParams,
  now: Date
): Promise<FinancialsScope> {
  const pick = parsePeriod(params.period, teamToday(now));
  const range = periodRange(pick);
  const all = await listRegionChoices(q);
  const offered = periodRegions(all, params.region, await regionsSailing(q, range));
  const regionId =
    offered.length > 1 ? (offered.find((r) => r.id === params.region)?.id ?? null) : null;
  const named = ({ id, name }: RegionChoice) => ({ id, name });
  const inRegion = regionId ?? undefined;
  return {
    pick,
    range,
    regions: all.map(named),
    regionChoices: offered.length > 1 ? offered.map(named) : [],
    regionId,
    scope: { ...range, regionId: inRegion },
    instants: { ...instantsOf(range), regionId: inRegion },
  };
}

/** Guest money as it stands, every region's: what's owed, what's held, what's owed to owners. */
export async function heldNow(q: Queryable, now: Date): Promise<HeldNowVM> {
  const [owed, unsailed, balances] = await Promise.all([
    balancesOwed(q, {}),
    unsailedMoney(q, now),
    ownerBalances(q, now),
  ]);
  const owners = await ownerPayFacts(q, [...balances.keys()]);
  return {
    guestsOweCents: sumCents(owed.map((o) => o.balanceCents)),
    heldCents: unsailed.keptCents,
    sentToOwnersCents: sentToOwnersCents(unsailed.payouts),
    onHandCents: onHandCents(unsailed),
    noBoatTrips: unsailed.noBoatTrips,
    noBoatCents: unsailed.noBoatCents,
    owners: [...balances]
      .map(([ownerAccountId, b]) => ({
        ownerAccountId,
        name: owners.get(ownerAccountId)?.name ?? "An owner",
        ...b,
      }))
      .sort(
        (a, b) =>
          b.owedNowCents - a.owedNowCents ||
          b.toSailCents - a.toSailCents ||
          a.name.localeCompare(b.name)
      ),
  };
}

/** Commission by broker: earned on the trips sailing in the scope, paid in its instants. Most earned first. */
export async function brokerCommissions(
  q: Queryable,
  s: Pick<FinancialsScope, "scope" | "instants">,
  now: Date
): Promise<BrokerRowVM[]> {
  const [lines, paid] = await Promise.all([
    listCommissionLines(q, { sail: s.scope }),
    commissionsPaidByBroker(q, s.instants),
  ]);
  const earned = earnedByBroker(commissionLines(lines, now));
  const names = await getBrokerNames(q, [...earned.keys(), ...paid.map((p) => p.brokerId)]);
  return brokerRows(earned, paid, names);
}

/**
 * Other income, overhead and the take over the period (KOS net from every
 * region's trips, plus income, less overhead), with the monthly amounts it
 * counted.
 */
export async function companyTotals(
  q: Queryable,
  range: Period,
  kosNetCents: number,
  thisMonth: LocalMonth
): Promise<{ figures: CompanyFigures; recurring: CompanyRecurringListRow[] }> {
  const [entrySums, recurring] = await Promise.all([
    companyEntrySums(q, range),
    listCompanyRecurrings(q),
  ]);
  return {
    figures: companyFigures({
      kosNetCents,
      entrySums,
      recurring: recurring.map((r) => ({ ...r, cents: r.monthlyCents })),
      period: range,
      thisMonth,
    }),
    recurring,
  };
}

/**
 * The boats sailing in the scope by what KOS keeps from them, then by trips.
 * Each boat gets what its own lines and costs bring in, plus a share of the
 * trip's fee, discount and shared costs by what its lines charge
 * (kosKeepsByBoat, from the trips' facts: trip_figures keeps no per-boat
 * split). Trips counts the booked ones; a cancelled trip adds only what KOS
 * kept.
 */
export async function fleetLeaders(
  q: Queryable,
  scope: SailScope
): Promise<{ boatId: string; boatName: string; trips: number; kosKeepsCents: number }[]> {
  const sailingTrips = await q
    .select({ tripId: trips.id, stage: trips.stage })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(sailing(scope));
  if (sailingTrips.length === 0) return [];
  const tripIds = sailingTrips.map((t) => t.tripId);
  const facts = await loadTripMoneyFacts(q, tripIds);
  const boatRows = await q
    .select({ tripBoatId: tripBoats.id, boatId: boats.id, boatName: boats.name })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(inArray(tripBoats.tripId, tripIds));
  const boatOf = new Map(boatRows.map((r) => [r.tripBoatId, r]));

  const leaders = new Map<
    string,
    { boatId: string; boatName: string; trips: Set<string>; kosKeeps: Cents[] }
  >();
  for (const trip of sailingTrips) {
    const f = facts.get(trip.tripId);
    if (!f) continue;
    for (const share of kosKeepsByBoat(f)) {
      const boat = boatOf.get(share.tripBoatId);
      if (!boat) continue;
      let entry = leaders.get(boat.boatId);
      if (!entry) {
        entry = { boatId: boat.boatId, boatName: boat.boatName, trips: new Set(), kosKeeps: [] };
        leaders.set(boat.boatId, entry);
      }
      entry.kosKeeps.push(share.cents);
      if (BOOKED_STAGES.includes(trip.stage)) entry.trips.add(trip.tripId);
    }
  }
  return [...leaders.values()]
    .map((e) => ({
      boatId: e.boatId,
      boatName: e.boatName,
      trips: e.trips.size,
      kosKeepsCents: sumCents(e.kosKeeps),
    }))
    .sort(
      (a, b) =>
        b.kosKeepsCents - a.kosKeepsCents ||
        b.trips - a.trips ||
        a.boatName.localeCompare(b.boatName)
    );
}
