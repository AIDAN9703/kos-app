import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import {
  owedNowCents,
  ownerPayRecipients,
  payoutLines,
} from "@/features/owner-payouts/queries/payouts.reads";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { JobResult } from "../job.types";
import { activeRegionTimezones, statementPayouts, statementTripBoats } from "../queries/jobs.reads";
import { dedupeKeys, recipientKey } from "./dedupe-keys";
import {
  awaitingPayDecision,
  buildStatement,
  onStatement,
  type StatementPayout,
  type StatementTrip,
} from "./statement";
import { forEachItem, JobTally } from "./tally";
import { inLocalMonth, monthSearchRange, statementMonth, STATEMENT_DAYS } from "./windows";

/**
 * owner.monthly_statement at the start of the month (rule 11.6): last month's
 * trips with the owner pay for each, what was paid out that month, and what
 * is still to come for those trips. To every owner but the house account
 * that had a trip or a payout that month. Months are region-local. Once per
 * owner, month and recipient, so a run missed on the 1st is made up on the
 * 2nd or 3rd.
 * Owner pay, what's owed now and what holds it are owner-payouts' payoutLines
 * (one read for the month), so the statement matches Earnings. A trip boat
 * whose pay still awaits a staff decision is left out (awaitingPayDecision).
 */
export async function monthlyStatements(now: Date): Promise<JobResult> {
  const tally = new JobTally("monthly-statements", ["owners", "awaitingDecision", "noRecipient"]);
  const month = statementMonth(now, await activeRegionTimezones(db));
  if (!month) {
    tally.note(
      `Statements go out on days 1 to ${STATEMENT_DAYS} of the month, once every region is on the same day.`
    );
    return tally.result();
  }
  const range = monthSearchRange(month);
  const tripRows = (await statementTripBoats(db, range)).filter(
    (r) => inLocalMonth(r.startsAt, r.timezone, month) && onStatement(r)
  );
  const lines = new Map(
    (await payoutLines(db, { tripBoatIds: tripRows.map((r) => r.tripBoatId) }, now)).map((l) => [
      l.tripBoatId,
      l,
    ])
  );
  const payoutRows = (await statementPayouts(db, range)).filter((p) =>
    inLocalMonth(p.paidAt, p.timezone, month)
  );

  const owners = new Map<
    string,
    { name: string; trips: StatementTrip[]; payouts: StatementPayout[] }
  >();
  const ownerOf = (id: string, name: string) => {
    const o = owners.get(id) ?? { name, trips: [], payouts: [] };
    owners.set(id, o);
    return o;
  };
  for (const r of tripRows) {
    const line = lines.get(r.tripBoatId);
    if (!line) {
      tally.error(`trip boat ${r.tripBoatId}`, new Error("No payout line for this trip boat."));
      continue;
    }
    if (awaitingPayDecision(line.hold)) {
      tally.add("awaitingDecision");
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
  tally.add("owners", owners.size);

  await forEachItem(
    [...owners],
    tally,
    ([id]) => `owner ${id}`,
    async ([ownerAccountId, o]) => {
      const to = await ownerPayRecipients(db, ownerAccountId);
      if (to.length === 0) {
        tally.add("noRecipient");
        return;
      }
      const statement = buildStatement({ ownerName: o.name, month, trips: o.trips, payouts: o.payouts });
      const earningsUrl = `${getBaseUrl()}/owner/earnings`;
      const key = dedupeKeys.ownerStatement(ownerAccountId, month);
      for (const r of to) {
        tally.sent(
          await sendMessage({
            dedupeKey: recipientKey(key, r.email),
            channel: "EMAIL",
            template: "owner.monthly_statement",
            // Each Owner is greeted by their own first name, not the account's.
            data: { ...statement, ownerName: r.name ?? o.name, earningsUrl },
            to: { address: r.email, name: r.name },
            audience: "owner",
            links: { ownerAccountId },
          })
        );
      }
    }
  );
  return tally.result();
}
