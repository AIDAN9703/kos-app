import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import { ownerPayRecipients } from "@/features/owner-payouts/queries/payouts.reads";
import type { JobResult } from "../job.types";
import { activeRegionTimezones } from "../queries/jobs.reads";
import { dedupeKeys, recipientKey } from "./dedupe-keys";
import { buildStatement } from "./statement";
import { statementRows } from "./statement-rows";
import { forEachItem, JobTally } from "./tally";
import { statementMonth, STATEMENT_DAYS } from "./windows";

/**
 * owner.monthly_statement at the start of the month (rule 11.6): last month's
 * trips with the owner pay for each, what was paid out that month, and what
 * is still to come for those trips. To every owner but the house account
 * that had a trip or a payout that month. Months are region-local. Once per
 * owner, month and recipient, so a run missed on the 1st is made up on the
 * 2nd or 3rd.
 * The rows are statementRows (shared with Earnings' download), so the
 * statement matches Earnings.
 */
export async function monthlyStatements(now: Date): Promise<JobResult> {
  const tally = new JobTally("monthly-statements", ["owners", "awaitingDecision", "noRecipient"]);
  const month = statementMonth(now, await activeRegionTimezones(db));
  if (!month) {
    tally.note(
      `Statements go out on days 1 to ${STATEMENT_DAYS} of the month, once last month is over in every region.`
    );
    return tally.result();
  }
  const { owners, awaitingDecision, missingLines } = await statementRows(month, now);
  for (const id of missingLines) {
    tally.error(`trip boat ${id}`, new Error("No payout line for this trip boat."));
  }
  tally.add("awaitingDecision", awaitingDecision);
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
