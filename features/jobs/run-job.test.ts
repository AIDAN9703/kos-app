import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobStep } from "./job.types";

const m = vi.hoisted(() => ({
  steps: { tick: [] as JobStep[] } as Record<string, JobStep[]>,
  claimJobRun: vi.fn(),
  saveJobRunProgress: vi.fn(),
  finishJobRun: vi.fn(),
  tx: { fake: "tx" },
}));

vi.mock("./registry", () => ({ JOBS: m.steps }));
vi.mock("./queries/job-runs.writes", () => ({
  claimJobRun: m.claimJobRun,
  saveJobRunProgress: m.saveJobRunProgress,
  finishJobRun: m.finishJobRun,
}));
vi.mock("@/shared/lib/use-case", () => ({
  inTransaction: (work: (tx: unknown) => Promise<unknown>) => work(m.tx),
}));

import { runJob } from "./run-job";

const NOW = new Date("2026-10-22T13:00:00Z");

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  m.claimJobRun.mockResolvedValue({ claimed: true, id: "run-1" });
  m.saveJobRunProgress.mockResolvedValue(undefined);
  m.finishJobRun.mockResolvedValue(undefined);
});

describe("runJob", () => {
  it("claims a job_run, runs every step in order on the run's clock, and finishes the row", async () => {
    const order: string[] = [];
    const seen: Date[] = [];
    m.steps.tick = [
      {
        name: "a",
        run: async (now) => (order.push("a"), seen.push(now), { ok: true, counts: { n: 1 } }),
      },
      {
        name: "b",
        run: async (now) => (order.push("b"), seen.push(now), { ok: true, counts: { n: 2 } }),
      },
    ];

    const out = await runJob("tick", NOW);

    expect(order).toEqual(["a", "b"]);
    expect(seen).toEqual([NOW, NOW]);
    expect(out).toEqual({
      ok: true,
      steps: { a: { ok: true, counts: { n: 1 } }, b: { ok: true, counts: { n: 2 } } },
    });
    expect(m.claimJobRun).toHaveBeenCalledWith(m.tx, {
      job: "tick",
      now: NOW,
      staleBefore: new Date(NOW.getTime() - 14 * 60_000),
    });
    expect(m.saveJobRunProgress).toHaveBeenCalledTimes(2);
    expect(m.finishJobRun).toHaveBeenCalledTimes(1);
    const [, id, finish] = m.finishJobRun.mock.calls[0];
    expect(id).toBe("run-1");
    expect(finish).toMatchObject({ ok: true, error: null, result: { steps: out.steps } });
    expect(Object.keys(finish.result.durationsMs)).toEqual(["a", "b"]);
  });

  it("keeps going when a step throws, and records the error", async () => {
    const ran: string[] = [];
    m.steps.tick = [
      { name: "a", run: async () => (ran.push("a"), { ok: true, counts: {} }) },
      {
        name: "boom",
        run: async () => {
          throw new Error("database is down");
        },
      },
      { name: "c", run: async () => (ran.push("c"), { ok: true, counts: {} }) },
    ];

    const out = await runJob("tick", NOW);

    expect(ran).toEqual(["a", "c"]);
    expect(out.ok).toBe(false);
    expect(out.steps.boom).toEqual({ error: "database is down" });
    expect(m.finishJobRun.mock.calls[0][2]).toMatchObject({
      ok: false,
      error: "boom: database is down",
    });
  });

  it("is not ok when a step reports a problem without throwing", async () => {
    m.steps.tick = [{ name: "a", run: async () => ({ ok: false, counts: { failed: 1 } }) }];
    const out = await runJob("tick", NOW);
    expect(out.ok).toBe(false);
    expect(m.finishJobRun.mock.calls[0][2]).toMatchObject({ ok: false, error: null });
  });

  it("does nothing while another run of the job is going", async () => {
    const run = vi.fn();
    m.steps.tick = [{ name: "a", run }];
    m.claimJobRun.mockResolvedValue({
      claimed: false,
      id: "skip-1",
      runningId: "run-0",
      runningSince: new Date("2026-10-22T12:58:00Z"),
    });

    expect(await runJob("tick", NOW)).toEqual({ ok: true, steps: {}, skipped: "already_running" });
    expect(run).not.toHaveBeenCalled();
    expect(m.finishJobRun).not.toHaveBeenCalled();
  });

  it("never fails the run over the job_run bookkeeping", async () => {
    m.steps.tick = [{ name: "a", run: async () => ({ ok: true, counts: {} }) }];
    m.saveJobRunProgress.mockRejectedValue(new Error("lost connection"));
    m.finishJobRun.mockRejectedValue(new Error("lost connection"));
    expect(await runJob("tick", NOW)).toEqual({ ok: true, steps: { a: { ok: true, counts: {} } } });
  });

  it("refuses an unknown job", async () => {
    await expect(runJob("nope" as never, NOW)).rejects.toThrow("Unknown job: nope");
    expect(m.claimJobRun).not.toHaveBeenCalled();
  });
});
