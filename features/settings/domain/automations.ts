import { formatInTimeZone } from "date-fns-tz";
import { jobLateAt, jobSchedule, jobTitle, keyWords, nextRunAt, stepLabel } from "@/features/jobs/domain/job-words";
import type { AutomationJob, AutomationStep } from "@/features/settings/settings.types";
import { formatCents } from "@/shared/money";

/**
 * Settings > Automations (PORTALS 10.3): each scheduled job's last run, in
 * words. Read-only; failures reach staff through the bell, not here.
 */

/** Times read in the team's zone, where the desk is. */
const TEAM_TIMEZONE = "America/New_York";

/**
 * A step's counts in words, the ones that aren't zero: "3 sent", and a
 * money count (a key ending in Cents) as "$3,913.00 released".
 */
export function describeCounts(counts: Record<string, number>): string[] {
  return Object.entries(counts).flatMap(([key, value]) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return [];
    if (key.endsWith("Cents") && Number.isSafeInteger(value)) {
      return [`${formatCents(value)} ${keyWords(key.slice(0, -"Cents".length))}`];
    }
    return [`${value.toLocaleString("en-US")} ${keyWords(key)}`];
  });
}

interface StepOutcome {
  ok: boolean;
  error: string | null;
  counts: Record<string, number>;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The steps of a job_run's result ({ steps: { name: { ok, counts } | { error } } }). Anything else is ignored. */
export function readSteps(result: unknown): Map<string, StepOutcome> {
  const out = new Map<string, StepOutcome>();
  const steps = isRecord(result) && isRecord(result.steps) ? result.steps : {};
  for (const [name, raw] of Object.entries(steps)) {
    if (!isRecord(raw)) continue;
    if (typeof raw.error === "string") {
      out.set(name, { ok: false, error: raw.error, counts: {} });
      continue;
    }
    const counts = isRecord(raw.counts)
      ? Object.fromEntries(Object.entries(raw.counts).filter((e): e is [string, number] => typeof e[1] === "number"))
      : {};
    out.set(name, { ok: raw.ok === true, error: null, counts });
  }
  return out;
}

export interface JobRunFacts {
  job: string;
  startedAt: Date;
  finishedAt: Date | null;
  ok: boolean | null;
  error: string | null;
  result: unknown;
}

/** "Mon, Oct 26, 12:44 AM ET" */
export function teamTime(at: Date): string {
  return `${formatInTimeZone(at, TEAM_TIMEZONE, "EEE, MMM d, h:mm a")} ET`;
}

/**
 * Every job, in the registry's order with its steps in theirs, with what
 * its last run did, and when it runs next. A job that has never run has no
 * last run. `scheduled`: the schedule runs the jobs here (cronsRunHere);
 * elsewhere nothing is next and nothing is late.
 */
export function buildAutomations(
  jobs: readonly { name: string; steps: readonly string[] }[],
  runs: readonly JobRunFacts[],
  o: { now: Date; scheduled: boolean }
): AutomationJob[] {
  return jobs.map(({ name, steps }) => {
    const run = runs.find((r) => r.job === name) ?? null;
    const outcomes = run ? readSteps(run.result) : new Map<string, StepOutcome>();
    const next = o.scheduled ? nextRunAt(name, o.now) : null;
    const lateAt = run ? jobLateAt(name, run.startedAt) : null;
    return {
      job: name,
      title: jobTitle(name),
      schedule: jobSchedule(name),
      nextRunLabel: next ? teamTime(next) : null,
      late: o.scheduled && lateAt !== null && lateAt.getTime() <= o.now.getTime(),
      lastRun: run
        ? {
            startedLabel: teamTime(run.startedAt),
            state: run.finishedAt === null ? "running" : run.ok ? "ok" : "failed",
            error: run.error,
          }
        : null,
      steps: steps.map((step): AutomationStep => {
        const outcome = outcomes.get(step);
        return {
          name: step,
          label: stepLabel(step),
          state: !outcome ? "waiting" : outcome.ok ? "ok" : "failed",
          error: outcome?.error ?? null,
          counts: outcome ? describeCounts(outcome.counts) : [],
        };
      }),
    };
  });
}
