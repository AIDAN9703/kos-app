import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import { teamRecipients } from "@/features/messaging/recipients";
import { ownerPayRecipients } from "@/features/owner-payouts/queries/payouts.reads";
import { localDate } from "@/shared/domain/local-time";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import type { JobResult } from "../job.types";
import { boatsWithInsuranceEnding } from "../queries/jobs.reads";
import { dedupeKeys, recipientKey } from "./dedupe-keys";
import { forEachItem, JobTally } from "./tally";
import { insuranceWindow } from "./windows";

/**
 * owner.insurance_expiring when a live boat's insurance ends within 30 days
 * (rule 3.7): to the owner, and to the team. A house boat's owner is KOS, so
 * only the team hears. Once per boat, expiry date, audience and recipient, so
 * a renewed policy that lapses again is reminded again. The owner's
 * recipients are the ones owner-payouts mails about money (ownerPayRecipients),
 * so every owner email goes to the same people.
 */
export async function insuranceReminders(now: Date): Promise<JobResult> {
  const tally = new JobTally("insurance-reminders", [
    "boats",
    "noOwnerRecipient",
    "noTeamRecipient",
  ]);
  const boats = await boatsWithInsuranceEnding(db, insuranceWindow(now));
  tally.add("boats", boats.length);
  if (boats.length === 0) return tally.result();

  const team = await teamRecipients(db, {});
  const base = getBaseUrl();

  await forEachItem(
    boats,
    tally,
    (b) => `boat ${b.boatId}`,
    async (boat) => {
      // The region-local date the policy lapses: from then the boat can't be booked.
      const expiry = localDate(boat.insuranceExpiry, boat.timezone);
      if (!boat.ownerIsHouse) {
        const to = await ownerPayRecipients(db, boat.ownerAccountId);
        if (to.length === 0) tally.add("noOwnerRecipient");
        const key = dedupeKeys.insurance(boat.boatId, expiry, "owner");
        for (const r of to) {
          tally.sent(
            await sendMessage({
              dedupeKey: recipientKey(key, r.email),
              channel: "EMAIL",
              template: "owner.insurance_expiring",
              data: {
                boatName: boat.boatName,
                expiry,
                audience: "owner",
                boatUrl: `${base}/owner/boats/${boat.boatId}`,
              },
              to: { address: r.email, name: r.name },
              audience: "owner",
              links: { ownerAccountId: boat.ownerAccountId },
            })
          );
        }
      }
      if (team.length === 0) tally.add("noTeamRecipient");
      const key = dedupeKeys.insurance(boat.boatId, expiry, "team");
      for (const address of team) {
        tally.sent(
          await sendMessage({
            dedupeKey: recipientKey(key, address),
            channel: "EMAIL",
            template: "owner.insurance_expiring",
            data: {
              boatName: boat.boatName,
              expiry,
              audience: "team",
              boatUrl: `${base}/admin/boats/${boat.boatId}`,
            },
            to: { address },
            audience: "team",
            links: { ownerAccountId: boat.ownerAccountId },
          })
        );
      }
    }
  );
  return tally.result();
}
