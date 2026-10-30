import { describe, expect, it } from "vitest";
import {
  automationStacks,
  automationsSummary,
  buildAutomations,
  describeCounts,
  readSteps,
  teamTime,
} from "./automations";
import type { AutomationJob } from "@/features/settings/settings.types";

describe("describeCounts", () => {
  it("says the counts that aren't zero, money as money", () => {
    expect(
      describeCounts({
        sent: 3,
        failed: 0,
        noTeamRecipient: 1,
        releasedCents: 391300,
        madeUpCents: 0,
      })
    ).toEqual(["3 sent", "1 no team recipient", "$3,913.00 released"]);
  });

  it("says nothing when the step had nothing to do", () => {
    expect(describeCounts({ candidates: 0, errors: 0 })).toEqual([]);
  });

  it("says one of a thing in the singular", () => {
    expect(
      describeCounts({
        synced: 1,
        calendars: 1,
        replies: 1,
        matches: 1,
        boats: 2,
        past: 1,
        status: 1,
      })
    ).toEqual(["1 synced", "1 calendar", "1 reply", "1 match", "2 boats", "1 past", "1 status"]);
  });
});

describe("readSteps", () => {
  it("reads each step's outcome from a job_run result", () => {
    const steps = readSteps({
      steps: {
        "sweep-holds": { ok: true, counts: { expired: 2, past: 0 } },
        "stripe-reconcile": { error: "Stripe is down" },
        "lose-expired": { ok: false, counts: { failed: 1, note: "x" } },
        junk: 4,
      },
      durationsMs: { "sweep-holds": 10 },
    });
    expect(Object.fromEntries(steps)).toEqual({
      "sweep-holds": { ok: true, error: null, counts: { expired: 2, past: 0 } },
      "stripe-reconcile": { ok: false, error: "Stripe is down", counts: {} },
      "lose-expired": { ok: false, error: null, counts: { failed: 1 } },
    });
  });

  it("reads nothing from a result that isn't one", () => {
    expect(readSteps(null).size).toBe(0);
    expect(readSteps({ skipped: "already_running" }).size).toBe(0);
  });
});

describe("buildAutomations", () => {
  const jobs = [
    { name: "tick", steps: ["sweep-holds", "lose-expired", "retry-messages"] },
    { name: "daily", steps: ["stripe-reconcile"] },
    { name: "owner-payouts", steps: ["owner-payouts"] },
  ];
  const startedAt = new Date("2026-10-26T04:44:24Z");

  it("lists every job in the registry's order with its steps in theirs and the last run's outcome", () => {
    const view = buildAutomations(
      jobs,
      [
        {
          job: "tick",
          startedAt,
          finishedAt: new Date("2026-10-26T04:44:41Z"),
          ok: false,
          error: "lose-expired failed",
          result: {
            steps: {
              "retry-messages": { ok: true, counts: { sent: 0 } },
              "sweep-holds": { ok: true, counts: { expired: 2 } },
              "lose-expired": { ok: false, counts: { failed: 1 } },
            },
          },
        },
        { job: "daily", startedAt, finishedAt: null, ok: null, error: null, result: { steps: {} } },
      ],
      { now: new Date("2026-10-26T05:00:00Z"), scheduled: false }
    );

    expect(view.map((j) => [j.job, j.title, j.lastRun?.state ?? null])).toEqual([
      ["tick", "Trips and messages", "failed"],
      ["daily", "Daily checks", "running"],
      ["owner-payouts", "Owner payouts", null],
    ]);
    expect(view[0].lastRun?.startedLabel).toBe("Mon, Oct 26, 12:44 AM ET");
    expect(view[0].steps).toEqual([
      {
        name: "sweep-holds",
        label: "Release expired holds",
        state: "ok",
        error: null,
        counts: ["2 expired"],
      },
      {
        name: "lose-expired",
        label: "Close past unpaid trips",
        state: "failed",
        error: null,
        counts: ["1 failed"],
      },
      {
        name: "retry-messages",
        label: "Retry failed messages",
        state: "ok",
        error: null,
        counts: [],
      },
    ]);
    expect(view[1].steps).toEqual([
      {
        name: "stripe-reconcile",
        label: "Stripe reconcile",
        state: "waiting",
        error: null,
        counts: [],
      },
    ]);
  });

  it("names a job or step it doesn't know from its key", () => {
    const [job] = buildAutomations([{ name: "new-thing", steps: ["do-stuff"] }], [], {
      now: startedAt,
      scheduled: true,
    });
    expect([job.title, job.steps[0].label, job.lastRun]).toEqual(["New thing", "Do stuff", null]);
    expect([job.nextRunLabel, job.late]).toEqual([null, false]);
  });

  it("gives the next run and flags a late job only where the schedule runs the jobs", () => {
    const runs = [
      {
        job: "tick",
        startedAt,
        finishedAt: startedAt,
        ok: true,
        error: null,
        result: { steps: {} },
      },
      {
        job: "daily",
        startedAt,
        finishedAt: startedAt,
        ok: true,
        error: null,
        result: { steps: {} },
      },
    ];
    // 45 minutes on: the tick (every 15) is late, the daily isn't.
    const now = new Date(startedAt.getTime() + 45 * 60_000);
    const scheduled = buildAutomations(jobs, runs, { now, scheduled: true });
    expect(scheduled.map((j) => [j.job, j.late, j.nextRunLabel])).toEqual([
      ["tick", true, "Mon, Oct 26, 1:30 AM ET"],
      ["daily", false, "Mon, Oct 26, 9:00 AM ET"],
      ["owner-payouts", false, "Mon, Oct 26, 11:00 AM ET"],
    ]);
    const local = buildAutomations(jobs, runs, { now, scheduled: false });
    expect(local.map((j) => [j.late, j.nextRunLabel])).toEqual([
      [false, null],
      [false, null],
      [false, null],
    ]);
  });
});

describe("teamTime", () => {
  it("reads a time in Eastern", () => {
    expect(teamTime(new Date("2026-07-04T16:05:00Z"))).toBe("Sat, Jul 4, 12:05 PM ET");
  });
});

describe("automationsSummary", () => {
  const job = (title: string, over: Partial<AutomationJob> = {}): AutomationJob => ({
    job: title.toLowerCase(),
    title,
    schedule: "Every day",
    nextRunLabel: null,
    late: false,
    lastRun: { startedLabel: "Mon, Oct 26, 12:30 AM ET", state: "ok", error: null },
    steps: [],
    ...over,
  });

  it("says every run went fine, and that nothing is scheduled off production", () => {
    expect(automationsSummary([job("Daily checks"), job("Owner payouts")], false)).toBe(
      "Every job's last run went fine. Nothing runs on a schedule here: the schedule runs the jobs in production only."
    );
  });

  it("names the jobs that failed or are late, and those that haven't run", () => {
    const failed = job("Daily checks", {
      lastRun: { startedLabel: "x", state: "failed", error: "boom" },
    });
    expect(
      automationsSummary(
        [failed, job("Calendar import", { late: true }), job("Owner payouts")],
        true
      )
    ).toBe(
      "Daily checks failed its last run. Calendar import is late. Failures and late jobs also go to the bell."
    );
    expect(
      automationsSummary([job("Daily checks"), job("Owner payouts", { lastRun: null })], true)
    ).toBe(
      "Every job's last run went fine; Owner payouts hasn't run yet. Failures and late jobs also go to the bell."
    );
  });

  it("names a job whose last run never finished, instead of saying every run went fine", () => {
    const running = job("Owner payouts", {
      lastRun: { startedLabel: "x", state: "running", error: null },
    });
    expect(automationsSummary([running, job("Daily checks")], true)).toBe(
      "Owner payouts hasn't finished its last run. Failures and late jobs also go to the bell."
    );
    expect(
      automationsSummary([running, job("Daily checks", { lastRun: { ...running.lastRun! } })], true)
    ).toBe(
      "Owner payouts and Daily checks haven't finished their last run. Failures and late jobs also go to the bell."
    );
  });
});

describe("automationStacks", () => {
  const steps = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      name: `s${i}`,
      label: "",
      state: "ok" as const,
      error: null,
      counts: [],
    }));
  const ran = { startedLabel: "x", state: "ok" as const, error: null };
  const places = (stack: { place: number }[]) => stack.map((s) => s.place);

  it("puts each job on the shorter stack, keeping its place in the order", () => {
    const jobs = [12, 5, 1, 1, 1].map((n) => ({ lastRun: ran, steps: steps(n) }));
    const [a, b] = automationStacks(jobs);
    expect([places(a), places(b)]).toEqual([
      [0, 4],
      [1, 2, 3],
    ]);
    expect(a[1].job).toBe(jobs[4]);
  });

  it("counts a job that hasn't run as its title alone", () => {
    const jobs = [
      { lastRun: null, steps: steps(10) },
      { lastRun: ran, steps: steps(1) },
      { lastRun: ran, steps: steps(1) },
    ];
    const [a, b] = automationStacks(jobs);
    expect([places(a), places(b)]).toEqual([[0, 2], [1]]);
  });
});
