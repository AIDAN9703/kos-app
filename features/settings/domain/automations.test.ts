import { describe, expect, it } from "vitest";
import { buildAutomations, describeCounts, readSteps, teamTime } from "./automations";

describe("describeCounts", () => {
  it("says the counts that aren't zero, money as money", () => {
    expect(
      describeCounts({ sent: 3, failed: 0, noTeamRecipient: 1, releasedCents: 391300, madeUpCents: 0 })
    ).toEqual(["3 sent", "1 no team recipient", "$3,913.00 released"]);
  });

  it("says nothing when the step had nothing to do", () => {
    expect(describeCounts({ candidates: 0, errors: 0 })).toEqual([]);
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
    const view = buildAutomations(jobs, [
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
    ]);

    expect(view.map((j) => [j.job, j.title, j.lastRun?.state ?? null])).toEqual([
      ["tick", "Trips and messages", "failed"],
      ["daily", "Daily checks", "running"],
      ["owner-payouts", "Owner payouts", null],
    ]);
    expect(view[0].lastRun?.startedLabel).toBe("Mon, Oct 26, 12:44 AM ET");
    expect(view[0].steps).toEqual([
      { name: "sweep-holds", label: "Release expired holds", state: "ok", error: null, counts: ["2 expired"] },
      { name: "lose-expired", label: "Close past unpaid trips", state: "failed", error: null, counts: ["1 failed"] },
      { name: "retry-messages", label: "Retry failed messages", state: "ok", error: null, counts: [] },
    ]);
    expect(view[1].steps).toEqual([
      { name: "stripe-reconcile", label: "Stripe reconcile", state: "waiting", error: null, counts: [] },
    ]);
  });

  it("names a job or step it doesn't know from its key", () => {
    const [job] = buildAutomations([{ name: "new-thing", steps: ["do-stuff"] }], []);
    expect([job.title, job.steps[0].label, job.lastRun]).toEqual(["New thing", "Do stuff", null]);
  });
});

describe("teamTime", () => {
  it("reads a time in Eastern", () => {
    expect(teamTime(new Date("2026-07-04T16:05:00Z"))).toBe("Sat, Jul 4, 12:05 PM ET");
  });
});
