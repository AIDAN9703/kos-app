import { clearOldSessions } from "@/features/auth/use-cases/clear-old-sessions";
import { sweepExpiredHolds } from "@/features/availability/use-cases/sweep-expired-holds";
import { syncAllExternalCalendarsFlow } from "@/features/availability/use-cases/sync-all-external-calendars.flow";
import { alertRepliesDueFlow } from "@/features/inquiries/use-cases/alert-replies-due.flow";
import { closeStaleLeads } from "@/features/inquiries/use-cases/close-stale-leads";
import { refreshRecentResultsFlow } from "@/features/marketing/campaign-results.flow";
import { campaignTextsFlow } from "@/features/marketing/campaign-texts.flow";
import { syncCustomersToResendFlow } from "@/features/marketing/resend-sync.flow";
import { followBufferPostsFlow } from "@/features/marketing/social-publish.flow";
import { publishDuePostsFlow } from "@/features/blog/publish-due-posts.flow";
import { retryFailedMessagesFlow } from "@/features/messaging/send";
import {
  auditTripFiguresFlow,
  catchUpTripFiguresFlow,
} from "@/features/money/use-cases/refresh-trip-figures.flow";
import { runDailyPayoutsFlow } from "@/features/owner-payouts/use-cases/run-daily-payouts.flow";
import { expireStaleCheckoutsFlow } from "@/features/payments/use-cases/expire-stale-checkouts.flow";
import { reconcileStripeFlow } from "@/features/payments/use-cases/reconcile-stripe.flow";
import { completeEndedTrips } from "@/features/trips/use-cases/complete-ended-trips";
import { confirmReadyTripsFlow } from "@/features/trips/use-cases/confirm-ready-trips.flow";
import { loseExpiredTrips } from "@/features/trips/use-cases/lose-expired-trips";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase, type UseCase } from "@/shared/lib/use-case";
import type { JobName, JobResult, JobStep } from "./job.types";
import { balanceReminders } from "./jobs/balance-reminders";
import { captainTomorrowNotices } from "./jobs/captain-tomorrow";
import { chatNudges } from "./jobs/chat-nudges";
import { insuranceReminders } from "./jobs/insurance-reminders";
import { monthlyStatements } from "./jobs/monthly-statements";
import { notConfirmedAlerts } from "./jobs/not-confirmed-alerts";
import { ownerAskJobs } from "./jobs/owner-asks";
import { ownerDeclineEscalations } from "./jobs/owner-declines";
import { thankYouEmails } from "./jobs/thank-you";
import { tripDetailsEmails } from "./jobs/trip-details";
import { welcomeEmails } from "./jobs/welcome-email";

/** A step that is a flow taking the run's clock. */
function flowStep(name: string, run: (now: Date) => Promise<JobResult>): JobStep {
  return { name, run };
}

/**
 * A step that is one use case: one transaction, as the CRON actor named after
 * the step, on the run's clock. Its counts are what it returns; it is ok
 * unless it counts items that `failed` (a batch's savepoints).
 */
function transactionStep<O extends Record<string, number>>(
  name: string,
  useCase: UseCase<Record<string, never>, O>
): JobStep {
  return {
    name,
    run: async (now) => {
      const counts: Record<string, number> = {
        ...(await runUseCase(useCase, {}, cronActor(name), { now })),
      };
      return { ok: (counts.failed ?? 0) === 0, counts };
    },
  };
}

/**
 * Every job's steps, in the order of ARCHITECTURE section 8. runJob runs each
 * step in its own try/catch, so one failing never stops the rest. Every step
 * is safe to repeat: state checks plus message dedupe keys.
 */
export const JOBS: Record<JobName, JobStep[]> = {
  /** Every 15 minutes. */
  tick: [
    transactionStep("sweep-holds", sweepExpiredHolds),
    flowStep("expire-checkouts", expireStaleCheckoutsFlow),
    transactionStep("complete-trips", completeEndedTrips),
    transactionStep("lose-expired", loseExpiredTrips),
    flowStep("confirm-ready", confirmReadyTripsFlow),
    flowStep("trip-figures", catchUpTripFiguresFlow),
    flowStep("reply-alerts", alertRepliesDueFlow),
    flowStep("not-confirmed-alerts", notConfirmedAlerts),
    flowStep("owner-asks", ownerAskJobs),
    flowStep("owner-declines", ownerDeclineEscalations),
    flowStep("trip-details", tripDetailsEmails),
    flowStep("balance-reminders", balanceReminders),
    flowStep("thank-you", thankYouEmails),
    flowStep("welcome-email", welcomeEmails),
    flowStep("chat-nudges", chatNudges),
    flowStep("retry-messages", retryFailedMessagesFlow),
    flowStep("campaign-texts", campaignTextsFlow),
    flowStep("publish-news", publishDuePostsFlow),
  ],
  /** 13:00 UTC, the morning in Miami. */
  daily: [
    flowStep("insurance-reminders", insuranceReminders),
    flowStep("stripe-reconcile", reconcileStripeFlow),
    flowStep("monthly-statements", monthlyStatements),
    flowStep("captain-tomorrow", captainTomorrowNotices),
    transactionStep("close-stale-leads", closeStaleLeads),
    transactionStep("clear-old-sessions", clearOldSessions),
    flowStep("trip-figures-audit", auditTripFiguresFlow),
  ],
  /** Hourly: the iCal import, then flagImportClashes (both inside the flow). */
  "calendar-sync": [flowStep("calendar-sync", syncAllExternalCalendarsFlow)],
  /**
   * Hourly: Resend's lists catch up with the mailing list (rule 14.2). Everyone new or
   * changed whom the rule allows goes on, unsubscribes are passed on, and people the
   * rule now leaves out come off. Then the results of the campaigns that went out lately,
   * and what became of the posts in Buffer (rule 14.8).
   */
  "marketing-sync": [
    flowStep("marketing-sync", () => syncCustomersToResendFlow()),
    flowStep("campaign-results", refreshRecentResultsFlow),
    flowStep("buffer-posts", followBufferPostsFlow),
  ],
  /**
   * Daily: owners' held pay goes out on its payout date (payoutDue, PORTALS 8.6).
   * The route's maxDuration is 300.
   */
  "owner-payouts": [
    flowStep("owner-payouts", async (now) => {
      const run = await runDailyPayoutsFlow(now);
      return {
        ok: run.failed === 0,
        counts: {
          released: run.released,
          releasedCents: run.releasedCents,
          madeUpCents: run.madeUpCents,
          reversedCents: run.reversedCents,
          waiting: run.waiting,
          failed: run.failed,
        },
      };
    }),
  ],
};
