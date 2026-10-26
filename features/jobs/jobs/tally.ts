import type { SendResult } from "@/features/messaging/send";
import type { JobResult } from "../job.types";

/** Notes kept on a step's result; the rest are only in the server log. */
const MAX_NOTES = 20;

/**
 * Counts what a job step did, for its JobResult and the job_run row. A step
 * is ok when nothing threw and no send failed (the retry-messages step
 * re-sends failed messages, but the run should still show it).
 */
export class JobTally {
  private readonly counts: Record<string, number> = { errors: 0 };
  private readonly notes: string[] = [];

  constructor(
    private readonly step: string,
    keys: readonly string[] = []
  ) {
    for (const key of keys) this.counts[key] = 0;
  }

  add(key: string, n = 1): void {
    this.counts[key] = (this.counts[key] ?? 0) + n;
  }

  /** What sendMessage did: sent, duplicate (already sent), skipped, redirected or failed. */
  sent(result: SendResult): void {
    this.add(result);
  }

  /** What alertTeam did, recipient by recipient; nobody to alert is noTeamRecipient. */
  alerted(results: readonly SendResult[]): void {
    if (results.length === 0) this.add("noTeamRecipient");
    for (const result of results) this.sent(result);
  }

  note(text: string): void {
    if (this.notes.length < MAX_NOTES) this.notes.push(text);
  }

  /** One item failed; the step goes on with the rest. */
  error(subject: string, error: unknown): void {
    this.add("errors");
    console.error(`[job ${this.step}] ${subject}:`, error);
    this.note(`${subject}: ${error instanceof Error ? error.message : String(error)}`);
  }

  result(): JobResult {
    const ok = this.counts.errors === 0 && (this.counts.failed ?? 0) === 0;
    return this.notes.length > 0
      ? { ok, counts: { ...this.counts }, notes: [...this.notes] }
      : { ok, counts: { ...this.counts } };
  }
}

/** Works through the items one at a time; one throwing never stops the rest. */
export async function forEachItem<T>(
  items: readonly T[],
  tally: JobTally,
  subject: (item: T) => string,
  work: (item: T) => Promise<void>
): Promise<void> {
  for (const item of items) {
    try {
      await work(item);
    } catch (error) {
      tally.error(subject(item), error);
    }
  }
}

/** The read's work items, each key once, in order: one key is one message. */
export function uniqueWork<W extends { dueKey: string }>(work: readonly W[]): W[] {
  const byKey = new Map<string, W>();
  for (const w of work) if (!byKey.has(w.dueKey)) byKey.set(w.dueKey, w);
  return [...byKey.values()];
}
