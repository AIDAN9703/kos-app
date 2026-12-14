import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import {
  behindTripIds,
  figuresBehind,
  tripIdsAfter,
} from "@/features/money/queries/trip-figures.reads";
import {
  refreshNotes,
  refreshPages,
  type RefreshResult,
} from "@/features/money/queries/trip-figures.writes";
import { inTransaction } from "@/shared/lib/use-case";

/** The lines naming each trip that differed or failed, each also logged. */
async function problems(changed: RefreshResult["changed"], failed: string[]): Promise<string[]> {
  const notes = await refreshNotes(db, changed, failed);
  for (const note of notes) console.error("[trip-figures]", note);
  return notes;
}

/**
 * Job step trip-figures: works out again every trip whose figures are behind (a refresh
 * skipped or lost after its commit, a lock-less writer, a rules change), 100 per transaction.
 * Not ok while a trip can't be worked out. `left` counts what is still behind afterwards.
 */
export async function catchUpTripFiguresFlow(): Promise<JobResult> {
  const { refreshed, changed, failed } = await refreshPages(db, behindTripIds, 100, inTransaction);
  const notes = await problems([], failed);
  return {
    ok: failed.length === 0,
    counts: {
      refreshed: refreshed.length,
      changed: changed.length,
      failed: failed.length,
      left: await figuresBehind(db),
    },
    ...(notes.length > 0 ? { notes } : {}),
  };
}

/**
 * Job step trip-figures-audit: compares every trip's stored figures with its facts, under its
 * lock, 200 per transaction. An unmarked trip whose row is missing or differed is drift, not a race: something
 * changed its money without lockTrip. It is repaired here, and the step still fails, because
 * the cause needs a person. A trip in use is skipped: its holder stamped it and refreshes it.
 */
export async function auditTripFiguresFlow(): Promise<JobResult> {
  const { refreshed, changed, failed, skipped } = await refreshPages(
    db,
    tripIdsAfter,
    200,
    inTransaction
  );
  const drifted = changed.filter((c) => c.wasCurrent);
  const notes = await problems(drifted, failed);
  return {
    ok: drifted.length === 0 && failed.length === 0,
    counts: {
      checked: refreshed.length + failed.length,
      drifted: drifted.length,
      failed: failed.length,
      skipped,
    },
    ...(notes.length > 0 ? { notes } : {}),
  };
}
