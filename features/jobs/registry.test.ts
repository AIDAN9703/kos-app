import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => {
  const flow = (name: string) =>
    Object.assign(
      vi.fn(async () => ({ ok: true, counts: { [name]: 1 } })),
      { flowName: name }
    );
  return {
    runUseCase: vi.fn(),
    sweepExpiredHolds: vi.fn(),
    completeEndedTrips: vi.fn(),
    loseExpiredTrips: vi.fn(),
    confirmReadyTripsFlow: vi.fn(),
    expireStaleCheckoutsFlow: flow("expire"),
    alertRepliesDueFlow: flow("replies"),
    retryFailedMessagesFlow: flow("retry"),
    reconcileStripeFlow: flow("reconcile"),
    syncAllExternalCalendarsFlow: flow("calendars"),
    syncCustomersToResendFlow: flow("resend"),
    refreshRecentResultsFlow: flow("campaignResults"),
    campaignTextsFlow: flow("campaignTexts"),
    publishDuePostsFlow: flow("news"),
    runDailyPayoutsFlow: vi.fn(),
    notConfirmedAlerts: flow("notConfirmed"),
    ownerAskJobs: flow("ownerAsks"),
    ownerDeclineEscalations: flow("ownerDeclines"),
    closeStaleLeads: vi.fn(),
    clearOldSessions: vi.fn(),
    tripDetailsEmails: flow("tripDetails"),
    balanceReminders: flow("balance"),
    thankYouEmails: flow("thankYou"),
    welcomeEmails: flow("welcome"),
    chatNudges: flow("chatNudges"),
    insuranceReminders: flow("insurance"),
    monthlyStatements: flow("statements"),
    captainTomorrowNotices: flow("captainTomorrow"),
    catchUpTripFiguresFlow: flow("tripFigures"),
    auditTripFiguresFlow: flow("tripFiguresAudit"),
  };
});

vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/features/availability/use-cases/sweep-expired-holds", () => ({
  sweepExpiredHolds: m.sweepExpiredHolds,
}));
vi.mock("@/features/availability/use-cases/sync-all-external-calendars.flow", () => ({
  syncAllExternalCalendarsFlow: m.syncAllExternalCalendarsFlow,
}));
vi.mock("@/features/inquiries/use-cases/alert-replies-due.flow", () => ({
  alertRepliesDueFlow: m.alertRepliesDueFlow,
}));
vi.mock("@/features/inquiries/use-cases/close-stale-leads", () => ({
  closeStaleLeads: m.closeStaleLeads,
}));
vi.mock("@/features/auth/use-cases/clear-old-sessions", () => ({
  clearOldSessions: m.clearOldSessions,
}));
vi.mock("@/features/marketing/social-publish.flow", () => ({
  followBufferPostsFlow: vi.fn(async () => ({ ok: true, counts: {} })),
}));
vi.mock("@/features/marketing/campaign-results.flow", () => ({
  refreshRecentResultsFlow: m.refreshRecentResultsFlow,
}));
vi.mock("@/features/marketing/campaign-texts.flow", () => ({
  campaignTextsFlow: m.campaignTextsFlow,
}));
vi.mock("@/features/blog/publish-due-posts.flow", () => ({
  publishDuePostsFlow: m.publishDuePostsFlow,
}));
vi.mock("@/features/marketing/resend-sync.flow", () => ({
  syncCustomersToResendFlow: m.syncCustomersToResendFlow,
}));
vi.mock("@/features/messaging/send", () => ({
  retryFailedMessagesFlow: m.retryFailedMessagesFlow,
}));
vi.mock("@/features/money/use-cases/refresh-trip-figures.flow", () => ({
  catchUpTripFiguresFlow: m.catchUpTripFiguresFlow,
  auditTripFiguresFlow: m.auditTripFiguresFlow,
}));
vi.mock("@/features/owner-payouts/use-cases/run-daily-payouts.flow", () => ({
  runDailyPayoutsFlow: m.runDailyPayoutsFlow,
}));
vi.mock("@/features/payments/use-cases/expire-stale-checkouts.flow", () => ({
  expireStaleCheckoutsFlow: m.expireStaleCheckoutsFlow,
}));
vi.mock("@/features/payments/use-cases/reconcile-stripe.flow", () => ({
  reconcileStripeFlow: m.reconcileStripeFlow,
}));
vi.mock("@/features/trips/use-cases/confirm-ready-trips.flow", () => ({
  confirmReadyTripsFlow: m.confirmReadyTripsFlow,
}));
vi.mock("@/features/trips/use-cases/complete-ended-trips", () => ({
  completeEndedTrips: m.completeEndedTrips,
}));
vi.mock("@/features/trips/use-cases/lose-expired-trips", () => ({
  loseExpiredTrips: m.loseExpiredTrips,
}));
vi.mock("./jobs/balance-reminders", () => ({ balanceReminders: m.balanceReminders }));
vi.mock("./jobs/captain-tomorrow", () => ({ captainTomorrowNotices: m.captainTomorrowNotices }));
vi.mock("./jobs/chat-nudges", () => ({ chatNudges: m.chatNudges }));
vi.mock("./jobs/insurance-reminders", () => ({ insuranceReminders: m.insuranceReminders }));
vi.mock("./jobs/monthly-statements", () => ({ monthlyStatements: m.monthlyStatements }));
vi.mock("./jobs/not-confirmed-alerts", () => ({ notConfirmedAlerts: m.notConfirmedAlerts }));
vi.mock("./jobs/owner-asks", () => ({ ownerAskJobs: m.ownerAskJobs }));
vi.mock("./jobs/owner-declines", () => ({ ownerDeclineEscalations: m.ownerDeclineEscalations }));
vi.mock("./jobs/thank-you", () => ({ thankYouEmails: m.thankYouEmails }));
vi.mock("./jobs/trip-details", () => ({ tripDetailsEmails: m.tripDetailsEmails }));
vi.mock("./jobs/welcome-email", () => ({ welcomeEmails: m.welcomeEmails }));

import { JOBS } from "./registry";

const NOW = new Date("2026-10-22T13:00:00Z");
const names = (job: keyof typeof JOBS) => JOBS[job].map((s) => s.name);

beforeEach(() => vi.clearAllMocks());

describe("JOBS", () => {
  it("lists the steps of ARCHITECTURE section 8, in order", () => {
    expect(names("tick")).toEqual([
      "sweep-holds",
      "expire-checkouts",
      "complete-trips",
      "lose-expired",
      "confirm-ready",
      "trip-figures",
      "reply-alerts",
      "not-confirmed-alerts",
      "owner-asks",
      "owner-declines",
      "trip-details",
      "balance-reminders",
      "thank-you",
      "welcome-email",
      "chat-nudges",
      "retry-messages",
      "campaign-texts",
      "publish-news",
    ]);
    expect(names("daily")).toEqual([
      "insurance-reminders",
      "stripe-reconcile",
      "monthly-statements",
      "captain-tomorrow",
      "close-stale-leads",
      "clear-old-sessions",
      "trip-figures-audit",
    ]);
    expect(names("calendar-sync")).toEqual(["calendar-sync"]);
    expect(names("marketing-sync")).toEqual(["marketing-sync", "campaign-results", "buffer-posts"]);
    expect(names("owner-payouts")).toEqual(["owner-payouts"]);
  });

  it("runs a use case step in one transaction as the CRON actor, on the run's clock", async () => {
    m.runUseCase.mockResolvedValue({ expired: 2, past: 3 });
    const out = await JOBS.tick[0].run(NOW);
    expect(m.runUseCase).toHaveBeenCalledWith(
      m.sweepExpiredHolds,
      {},
      { kind: "CRON", job: "sweep-holds" },
      { now: NOW }
    );
    expect(out).toEqual({ ok: true, counts: { expired: 2, past: 3 } });

    m.runUseCase.mockResolvedValue({ completed: 1 });
    await JOBS.tick[2].run(NOW);
    expect(m.runUseCase).toHaveBeenLastCalledWith(
      m.completeEndedTrips,
      {},
      { kind: "CRON", job: "complete-trips" },
      { now: NOW }
    );
    m.runUseCase.mockResolvedValue({ lost: 1, flagged: 0, failed: 0 });
    expect(await JOBS.tick[3].run(NOW)).toEqual({
      ok: true,
      counts: { lost: 1, flagged: 0, failed: 0 },
    });
  });

  it("closes quiet leads in the daily job as a CRON use case", async () => {
    m.runUseCase.mockResolvedValue({ closed: 3, failed: 0 });
    const step = JOBS.daily.find((s) => s.name === "close-stale-leads")!;
    expect(await step.run(NOW)).toEqual({ ok: true, counts: { closed: 3, failed: 0 } });
    expect(m.runUseCase).toHaveBeenCalledWith(
      m.closeStaleLeads,
      {},
      { kind: "CRON", job: "close-stale-leads" },
      { now: NOW }
    );
  });

  it("clears old sessions in the daily job as a CRON use case", async () => {
    m.runUseCase.mockResolvedValue({ cleared: 4 });
    const step = JOBS.daily.find((s) => s.name === "clear-old-sessions")!;
    expect(await step.run(NOW)).toEqual({ ok: true, counts: { cleared: 4 } });
    expect(m.runUseCase).toHaveBeenCalledWith(
      m.clearOldSessions,
      {},
      { kind: "CRON", job: "clear-old-sessions" },
      { now: NOW }
    );
  });

  it("reports a batch step not ok when one of its trips failed", async () => {
    m.runUseCase.mockResolvedValue({ completed: 2, failed: 1 });
    expect(await JOBS.tick[2].run(NOW)).toEqual({
      ok: false,
      counts: { completed: 2, failed: 1 },
    });
  });

  it("passes the clock to every flow step", async () => {
    for (const job of ["tick", "daily", "calendar-sync"] as const) {
      for (const step of JOBS[job]) {
        if (
          [
            "sweep-holds",
            "complete-trips",
            "lose-expired",
            "close-stale-leads",
            "clear-old-sessions",
          ].includes(step.name)
        )
          continue;
        await step.run(NOW);
      }
    }
    for (const flow of [
      m.expireStaleCheckoutsFlow,
      m.alertRepliesDueFlow,
      m.notConfirmedAlerts,
      m.ownerAskJobs,
      m.ownerDeclineEscalations,
      m.tripDetailsEmails,
      m.balanceReminders,
      m.thankYouEmails,
      m.welcomeEmails,
      m.chatNudges,
      m.retryFailedMessagesFlow,
      m.insuranceReminders,
      m.reconcileStripeFlow,
      m.monthlyStatements,
      m.captainTomorrowNotices,
      m.syncAllExternalCalendarsFlow,
    ]) {
      expect(flow).toHaveBeenCalledWith(NOW);
    }
  });

  it("calls the marketing sync flow with its own default batch, then the results", async () => {
    await JOBS["marketing-sync"][0].run(NOW);
    expect(m.syncCustomersToResendFlow).toHaveBeenCalledWith();
    await JOBS["marketing-sync"][1].run(NOW);
    expect(m.refreshRecentResultsFlow).toHaveBeenCalledWith(NOW);
  });

  it("turns the payout run into counts, not ok when a payout failed", async () => {
    const run = {
      released: 2,
      releasedCents: 50_000,
      madeUpCents: 0,
      reversedCents: 0,
      waiting: 1,
      failed: 0,
    };
    m.runDailyPayoutsFlow.mockResolvedValue(run);
    expect(await JOBS["owner-payouts"][0].run(NOW)).toEqual({ ok: true, counts: run });
    expect(m.runDailyPayoutsFlow).toHaveBeenCalledWith(NOW);
    m.runDailyPayoutsFlow.mockResolvedValue({ ...run, failed: 1 });
    expect((await JOBS["owner-payouts"][0].run(NOW)).ok).toBe(false);
  });
});
