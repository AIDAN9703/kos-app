import { db } from "@/database/client";
import type { TemplateData } from "@/features/messaging/templates";
import { owedNowCents, payoutLines } from "@/features/owner-payouts/queries/payouts.reads";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { activeRegionTimezones, statementPayouts, statementTripBoats } from "../queries/jobs.reads";
import {
  awaitingPayDecision,
  buildStatement,
  onStatement,
  type StatementPayout,
  type StatementTrip,
} from "./statement";
import { monthIsOver } from "@/features/owner-dashboard/statement-months";
import { inLocalMonth, monthSearchRange } from "./windows";

/**
 * The rows of a month's owner statements (rule 11.6), shared by the 1st's
 * email (monthly-statements) and Earnings' download (one owner). Months are
 * region-local. Owner pay, what's owed now and what holds it are
 * owner-payouts' payoutLines, so the statement matches Earnings. A trip boat
 * whose pay still awaits a staff decision is left out (awaitingPayDecision).
 */

export interface StatementOwner {
  name: string;
  trips: StatementTrip[];
  payouts: StatementPayout[];
}

export interface StatementRows {
  owners: Map<string, StatementOwner>;
  /** Trip boats left out because staff haven't decided their pay. */
  awaitingDecision: number;
  /** Trip boats with no payout line (shouldn't happen; the job reports them). */
  missingLines: string[];
}

/** Every owner's statement rows for the month, or one owner's (`ownerAccountId`). */
export async function statementRows(
  month: string,
  now: Date,
  only?: { ownerAccountId: string }
): Promise<StatementRows> {
  const range = monthSearchRange(month);
  const mine = (id: string) => !only || id === only.ownerAccountId;
  const tripRows = (await statementTripBoats(db, range)).filter(
    (r) => mine(r.ownerAccountId) && inLocalMonth(r.startsAt, r.timezone, month) && onStatement(r)
  );
  const lines = new Map(
    (await payoutLines(db, { tripBoatIds: tripRows.map((r) => r.tripBoatId) }, now)).map((l) => [
      l.tripBoatId,
      l,
    ])
  );
  const payoutRows = (await statementPayouts(db, range)).filter(
    (p) => mine(p.ownerAccountId) && inLocalMonth(p.paidAt, p.timezone, month)
  );

  const rows: StatementRows = { owners: new Map(), awaitingDecision: 0, missingLines: [] };
  const ownerOf = (id: string, name: string) => {
    const o = rows.owners.get(id) ?? { name, trips: [], payouts: [] };
    rows.owners.set(id, o);
    return o;
  };
  for (const r of tripRows) {
    const line = lines.get(r.tripBoatId);
    if (!line) {
      rows.missingLines.push(r.tripBoatId);
      continue;
    }
    if (awaitingPayDecision(line.hold)) {
      rows.awaitingDecision += 1;
      continue;
    }
    ownerOf(r.ownerAccountId, r.ownerName).trips.push({
      tripRef: line.tripRef,
      boatName: line.boatName,
      startsAt: line.startsAt,
      timezone: line.timezone,
      ownerPayCents: line.position.owedCents,
      owedNowCents: owedNowCents(line),
    });
  }
  for (const p of payoutRows) {
    ownerOf(p.ownerAccountId, p.ownerName).payouts.push({
      tripRef: formatTripRef(p.tripNumber),
      boatName: p.boatName,
      tripStartsAt: p.tripStartsAt,
      timezone: p.timezone,
      amountCents: p.amountCents,
      reversedCents: p.reversedCents,
      paidAt: p.paidAt,
    });
  }
  return rows;
}

/**
 * One owner's statement for a month that's over (Earnings' download, PORTALS
 * 9.12): the same statement the 1st's email carries, with no button. A month
 * with nothing in it is an empty statement, not an error. Null while the
 * month is still running somewhere.
 */
export async function ownerMonthStatement(i: {
  ownerAccountId: string;
  ownerName: string;
  month: string;
  now: Date;
}): Promise<TemplateData["owner.monthly_statement"] | null> {
  if (!monthIsOver(i.month, i.now, await activeRegionTimezones(db))) return null;
  const rows = await statementRows(i.month, i.now, { ownerAccountId: i.ownerAccountId });
  const o = rows.owners.get(i.ownerAccountId);
  return buildStatement({
    ownerName: i.ownerName,
    month: i.month,
    trips: o?.trips ?? [],
    payouts: o?.payouts ?? [],
  });
}
