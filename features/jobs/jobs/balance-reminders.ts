import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { alertTeam } from "@/features/messaging/alerts";
import { sendMessage } from "@/features/messaging/send";
import { longDate } from "@/features/messaging/templates/format";
import { getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import { getTrip, tripsNeedingWork } from "@/features/trips/queries/trips.reads";
import { getBaseUrl } from "@/shared/lib/utils/base-url";
import type { JobResult } from "../job.types";
import { forEachItem, JobTally, uniqueWork } from "./tally";
import { balanceNotice } from "./windows";

/**
 * Rule 8.1, from 9:00 region-local: guest.balance_reminder from
 * balance_reminder_days before the due date, guest.balance_due on the day,
 * and a staff alert after it when it's still unpaid. Each once per trip and
 * due date, so moving the due date starts the reminders again. The windows
 * and the keys are tripsNeedingWork's; this re-checks the trip and its money,
 * and leaves alone a balance that money still clearing covers.
 */
export async function balanceReminders(now: Date): Promise<JobResult> {
  const tally = new JobTally("balance-reminders", [
    "candidates",
    "reminders",
    "due",
    "overdueAlerts",
    "notDue",
    "noEmail",
    "noTeamRecipient",
  ]);
  const policy = await getPolicy(db);
  const work = uniqueWork(await tripsNeedingWork(db, "balance", now, policy));
  tally.add("candidates", work.length);

  await forEachItem(
    work,
    tally,
    (w) => `trip ${w.tripId}`,
    async ({ tripId, dueKey }) => {
      const trip = await getTrip(db, tripId);
      if (!trip) {
        tally.add("notDue");
        return;
      }
      const email = await getTripEmailData(db, tripId);
      const notice = balanceNotice({
        tripId,
        dueKey,
        stage: trip.stage,
        payLater: trip.payLaterSetAt !== null,
        dueDate: email.money.dueDate,
        balanceCents: email.money.balanceCents,
        clearingCents: email.money.clearingCents,
      });
      if (!notice) {
        tally.add("notDue");
        return;
      }

      if (notice.kind === "overdue") {
        tally.add("overdueAlerts");
        tally.alerted(
          await alertTeam({
            kind: "overdue",
            subject: `${email.tripRef}: balance overdue`,
            heading: "Balance overdue",
            lines: [
              { label: "Trip", value: email.tripRef },
              { label: "Guest", value: email.customerName },
              {
                label: "Clearing",
                value: email.money.clearingCents > 0 ? "A bank payment is clearing" : null,
              },
              { label: "Was due", value: longDate(notice.dueDate) },
              ...email.boats.map((b) => ({ label: b.name, value: b.localWhen })),
            ],
            // With a bank payment clearing for part of it, no pay link can go out until it lands.
            note:
              email.money.clearingCents > 0
                ? "A bank payment is clearing for part of this balance. The guest can pay the rest online once it lands: collect it another way, move the due date or wait."
                : "Decide whether to remind the guest, move the due date or cancel.",
            figures: "trip",
            link: `${getBaseUrl()}/admin/trips/${tripId}`,
            tripId,
            dedupeKey: dueKey,
          })
        );
        return;
      }

      if (!email.customerEmail) {
        tally.add("noEmail");
        return;
      }
      const to = { address: email.customerEmail, name: email.customerName };
      const links = { customerId: trip.customerId, tripId };
      const data = { trip: email, dueDate: notice.dueDate };
      if (notice.kind === "reminder") {
        tally.add("reminders");
        tally.sent(
          await sendMessage({
            dedupeKey: dueKey,
            channel: "EMAIL",
            template: "guest.balance_reminder",
            data,
            to,
            audience: "guest",
            links,
          })
        );
      } else {
        tally.add("due");
        tally.sent(
          await sendMessage({
            dedupeKey: dueKey,
            channel: "EMAIL",
            template: "guest.balance_due",
            data,
            to,
            audience: "guest",
            links,
          })
        );
      }
    }
  );
  return tally.result();
}
