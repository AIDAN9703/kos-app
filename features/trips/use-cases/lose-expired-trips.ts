import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { AccessDenied } from "@/shared/lib/errors";
import { trySavepoint, type Ctx, type UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import { tripsNeedingWork } from "../queries/trips.reads";
import { lockTrip } from "../queries/trips.writes";
import { markTripLost } from "./mark-trip-lost";
import { adminTripUrl } from "../domain/trip-links";
import { moneyNow, queueTeamAlert, tripRef } from "./trip-helpers";

/** One trip whose date passed: lost when nothing came in, flagged to the team when money did. */
async function loseOrFlag(ctx: Ctx, tripId: string): Promise<"lost" | "flagged" | "skipped"> {
  const trip = await lockTrip(ctx.tx, tripId);
  if (trip.hiddenUntilPaid || (trip.stage !== "REQUESTED" && trip.stage !== "QUOTED")) {
    return "skipped";
  }
  const { money } = await moneyNow(ctx, trip.id);
  if (money.receivedCents > 0 || money.clearingCents > 0) {
    const ref = tripRef(trip);
    queueTeamAlert(ctx, {
      kind: "date_passed_paid",
      subject: `${ref}: the date passed, but money came in`,
      heading: "A paid trip's date passed before it was reserved",
      lines: [
        { label: "Trip", value: ref },
        { label: "Received", value: formatCents(money.receivedCents) },
        {
          label: "Clearing",
          value: money.clearingCents > 0 ? formatCents(money.clearingCents) : null,
        },
      ],
      note: "Reschedule it, or cancel and refund it.",
      link: adminTripUrl(trip.id),
      tripId: trip.id,
      dedupeKey: `team:date_passed_paid:${trip.id}`,
    });
    return "flagged";
  }
  await markTripLost(ctx, { tripId: trip.id, reason: "NO_ANSWER", note: "The date passed." });
  return "lost";
}

/**
 * Job lose-expired: REQUESTED and QUOTED trips with nothing received whose
 * first start has passed become LOST (rule 6.6). Paid ones are flagged, not closed.
 * Each trip runs in its own savepoint; one that fails is logged and counted
 * in `failed`, and the flag alert is sent once per trip.
 * Like completeEndedTrips, the batch is one transaction (a reported exception
 * to "trySavepoint in one place").
 */
export const loseExpiredTrips: UseCase<
  Record<string, never>,
  { lost: number; flagged: number; failed: number }
> = async (ctx) => {
  if (ctx.actor.kind !== "CRON" && ctx.actor.kind !== "SYSTEM") {
    throw new AccessDenied("Only the scheduled job closes trips in bulk.", 403);
  }
  const work = await tripsNeedingWork(ctx.tx, "lose", ctx.now, await getPolicy(ctx.tx));
  let lost = 0;
  let flagged = 0;
  let failed = 0;
  for (const w of work) {
    const r = await trySavepoint(ctx, (sp) => loseOrFlag(sp, w.tripId));
    if (!r.ok) {
      failed += 1;
      console.error("[lose-expired]", w.tripId, r.error);
    } else if (r.value === "lost") lost += 1;
    else if (r.value === "flagged") flagged += 1;
  }
  return { lost, flagged, failed };
};
