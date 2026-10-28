import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import type { OwnerCharterNote } from "@/features/messaging/templates/owner";
import { ownerRecipients } from "@/features/owner-accounts/queries/owner-recipients.reads";
import { answerByWords, askSchedule, ownerTextAllowed } from "@/features/trips/domain/owner-ask";
import { ownerAnswerUrl, ownerLinkSeed } from "@/features/trips/owner-link";
import { ownerKeys, ownerMessages } from "@/features/trips/owner-messages";
import { listOpenOwnerAsks } from "@/features/trips/queries/owner-asks.reads";
import { recordOwnerNoAnswer } from "@/features/trips/use-cases/answer-owner";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import type { JobResult } from "../job.types";
import { forEachItem, JobTally } from "./tally";

/**
 * Step owner-asks of the tick (PORTALS 7.4, 7.8; 10.1 rows 8, 9 and 12), for
 * every open ask: an owner asked and not answered, on a trip that hasn't
 * started.
 * - The ask's text, held through quiet hours, goes once texts may (8 AM
 *   boat-local), under the ask's own key, so it goes once.
 * - From halfway through the window, owner.confirm_reminder: the email at
 *   once, the text outside quiet hours (a short-notice ask texts any time).
 * - At the deadline, "No answer from Bayview" once per ask and the team alert
 *   (recordOwnerNoAnswer). The hold stays its 2 more hours; the sweeper
 *   releases it.
 * Every message has a dedupe key built from owner_asked_at: asking again
 * starts over, and a repeat run sends nothing twice.
 */
export async function ownerAskJobs(now: Date): Promise<JobResult> {
  const tally = new JobTally("owner-asks", ["candidates", "texts", "reminders", "noAnswer"]);
  const asks = await listOpenOwnerAsks(db, now);
  tally.add("candidates", asks.length);

  await forEachItem(
    asks,
    tally,
    (f) => `trip boat ${f.tripBoatId}`,
    async (f) => {
      const askedAt = f.ownerAskedAt;
      const dueAt = f.ownerAnswerDueAt;
      if (!askedAt || !dueAt) return;
      if (now.getTime() >= dueAt.getTime()) {
        const run = await runUseCase(
          recordOwnerNoAnswer,
          { tripBoatId: f.tripBoatId, askedAt },
          cronActor("owner-asks"),
          { now }
        );
        if (run.logged) tally.add("noAnswer");
        return;
      }
      const seed = ownerLinkSeed({
        id: f.tripBoatId,
        boatId: f.boatId,
        ownerAccountId: f.ownerAccountId,
        ownerAskedAt: askedAt,
      });
      if (!seed) return;
      const schedule = askSchedule({ askedAt, dueAt, startsAt: f.startsAt, timezone: f.timezone });
      const textOk = ownerTextAllowed(now, f.timezone, schedule.urgent);
      const recipients = await ownerRecipients(db, f.ownerAccountId);
      const url = ownerAnswerUrl(seed);
      const answerBy = answerByWords(dueAt, f.timezone);
      const data = (charter: OwnerCharterNote) => ({
        charter,
        answerBy,
        changed: null,
      });

      if (textOk && recipients.textTo) {
        for (const m of ownerMessages({
          facts: f,
          recipients,
          template: "owner.confirm_request",
          dedupeKey: ownerKeys.ask(f.tripBoatId, askedAt),
          url,
          data,
          email: false,
          text: true,
        })) {
          const result = await sendMessage(m);
          if (result !== "duplicate") tally.add("texts");
          tally.sent(result);
        }
      }

      if (now.getTime() >= schedule.remindAt.getTime()) {
        for (const m of ownerMessages({
          facts: f,
          recipients,
          template: "owner.confirm_reminder",
          dedupeKey: ownerKeys.reminder(f.tripBoatId, askedAt),
          url,
          data,
          text: textOk,
        })) {
          const result = await sendMessage(m);
          if (result !== "duplicate") tally.add("reminders");
          tally.sent(result);
        }
      }
    }
  );
  return tally.result();
}
