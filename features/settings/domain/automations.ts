import { formatInTimeZone } from "date-fns-tz";
import {
  jobLateAt,
  jobSchedule,
  jobTitle,
  keyWords,
  nextRunAt,
  stepLabel,
} from "@/features/jobs/domain/job-words";
import type { AutomationJob, AutomationStep } from "@/features/settings/settings.types";
import { formatCents } from "@/shared/money";

/**
 * Settings > Automations (PORTALS 10.3): each scheduled job's last run, in
 * words. Read-only; failures reach staff through the bell, not here.
 */

/** Times read in the team's zone, where the desk is. */
const TEAM_TIMEZONE = "America/New_York";

/**
 * A count's words for one of them: "calendars" → "calendar", "replies" →
 * "reply". Only the last word, and only a plain plural ("1 past", "1 sent", "1 analysis"
 * and "1 status" stay as they are).
 */
function singular(words: string): string {
  return words.replace(/(\w+)$/, (word) => {
    if (/ies$/.test(word)) return `${word.slice(0, -3)}y`;
    if (/(ch|sh|x|ss|z)es$/.test(word)) return word.slice(0, -2);
    if (/[^isu]s$/.test(word)) return word.slice(0, -1);
    return word;
  });
}

/**
 * A step's counts in words, the ones that aren't zero: "3 sent", "1
 * calendar", and a money count (a key ending in Cents) as "$3,913.00
 * released".
 */
export function describeCounts(counts: Record<string, number>): string[] {
  return Object.entries(counts).flatMap(([key, value]) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return [];
    if (key.endsWith("Cents") && Number.isSafeInteger(value)) {
      return [`${formatCents(value)} ${keyWords(key.slice(0, -"Cents".length))}`];
    }
    const words = keyWords(key);
    return [`${value.toLocaleString("en-US")} ${value === 1 ? singular(words) : words}`];
  });
}

interface StepOutcome {
  ok: boolean;
  error: string | null;
  counts: Record<string, number>;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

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
      ? Object.fromEntries(
          Object.entries(raw.counts).filter((e): e is [string, number] => typeof e[1] === "number")
        )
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

const listWords = (names: string[]) =>
  names.length <= 1
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * The page's one status line, so a healthy run needs no chip on every row:
 * what failed, is late or hasn't finished, by name, or that every last run
 * went fine, and whether the schedule runs the jobs here at all.
 */
export function automationsSummary(jobs: readonly AutomationJob[], scheduled: boolean): string {
  const failed = jobs.filter((j) => j.lastRun?.state === "failed").map((j) => j.title);
  const late = jobs.filter((j) => j.late).map((j) => j.title);
  const running = jobs.filter((j) => j.lastRun?.state === "running").map((j) => j.title);
  const neverRan = jobs.filter((j) => !j.lastRun).map((j) => j.title);
  const parts: string[] = [];
  if (failed.length > 0) {
    parts.push(`${listWords(failed)} failed ${failed.length === 1 ? "its" : "their"} last run.`);
  }
  if (late.length > 0) parts.push(`${listWords(late)} ${late.length === 1 ? "is" : "are"} late.`);
  // Still going, or died before it wrote its finish: not a run that went fine.
  if (running.length > 0) {
    parts.push(
      `${listWords(running)} ${running.length === 1 ? "hasn't finished its" : "haven't finished their"} last run.`
    );
  }
  if (parts.length === 0) {
    parts.push(
      neverRan.length === jobs.length
        ? "No job has run yet."
        : `Every job's last run went fine${neverRan.length > 0 ? `; ${listWords(neverRan)} ${neverRan.length === 1 ? "hasn't" : "haven't"} run yet` : ""}.`
    );
  }
  parts.push(
    scheduled
      ? "Failures and late jobs also go to the bell."
      : "Nothing runs on a schedule here: the schedule runs the jobs in production only."
  );
  return parts.join(" ");
}

/**
 * The jobs in two stacks of about the same height, each with its place in
 * the registry's order: each job goes on the shorter stack, its height
 * counted as its steps plus three for its title and run line (about what
 * they take on screen; a job that hasn't run shows no steps).
 */
export function automationStacks<J extends Pick<AutomationJob, "lastRun" | "steps">>(
  jobs: readonly J[]
): [{ job: J; place: number }[], { job: J; place: number }[]] {
  const stacks: [{ job: J; place: number }[], { job: J; place: number }[]] = [[], []];
  const heights = [0, 0];
  jobs.forEach((job, place) => {
    const side = heights[1] < heights[0] ? 1 : 0;
    stacks[side].push({ job, place });
    heights[side] += 3 + (job.lastRun ? job.steps.length : 0);
  });
  return stacks;
}
