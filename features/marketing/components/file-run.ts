import type { ImportedContact } from "@/features/marketing/lib/contact-import";
import type { ImportMode } from "@/features/marketing/lib/import-file";
import type { ImportOutcome, ImportPreview } from "@/features/marketing/marketing.types";
import {
  IMPORT_BATCH_MAX,
  IMPORT_CHECK_MAX,
  type ImportBatchInput,
  type ImportCheckInput,
} from "@/features/marketing/marketing.validation";
import type { ActionResponse } from "@/shared/lib/types/types";

/**
 * Sends a file of people to the server in batches, one after another, so a
 * list of 5,000 never waits on one long request. The server actions are
 * passed in, so this is tested without them.
 */

/**
 * Unsubscribing writes each person's history, so its batches are smaller
 * than adding's.
 */
const BATCH: Readonly<Record<ImportMode, number>> = { ADD: IMPORT_BATCH_MAX, OPT_OUT: 100 };

export const UNREACHABLE = "Couldn't reach the server.";

/** What a run has done so far; `sent` is where it carries on from. */
export interface FileProgress extends ImportOutcome {
  sent: number;
}

export const NOT_STARTED: FileProgress = { sent: 0, changed: 0, unchanged: 0, leftOut: 0 };

type Send<In, Out> = (input: In) => Promise<ActionResponse<Out>>;

/**
 * Every batch from `from` on. Stops at the first one that fails, with why:
 * a batch is saved whole or not at all, so running again from `progress`
 * neither repeats nor misses anyone.
 */
export async function runFile(
  file: { mode: ImportMode; list: string; people: ImportedContact[] },
  from: FileProgress,
  send: Send<ImportBatchInput, ImportOutcome>,
  onProgress: (progress: FileProgress) => void
): Promise<{ progress: FileProgress; error: string | null }> {
  let progress = from;
  while (progress.sent < file.people.length) {
    const people = file.people.slice(progress.sent, progress.sent + BATCH[file.mode]);
    const result = await send({ mode: file.mode, list: file.list, people }).catch(() => null);
    if (!result?.success || !result.data) {
      return { progress, error: result?.error ?? UNREACHABLE };
    }
    progress = {
      sent: progress.sent + people.length,
      changed: progress.changed + result.data.changed,
      unchanged: progress.unchanged + result.data.unchanged,
      leftOut: progress.leftOut + result.data.leftOut,
    };
    onProgress(progress);
  }
  return { progress, error: null };
}

/** How many of the file's people nothing would happen to, and why, or why that couldn't be checked. */
export async function checkFile(
  file: { mode: ImportMode; people: ImportedContact[] },
  check: Send<ImportCheckInput, ImportPreview>
): Promise<{ would: ImportPreview; error: null } | { would: null; error: string }> {
  const would: ImportPreview = { unchanged: 0, leftOut: 0 };
  for (let i = 0; i < file.people.length; i += IMPORT_CHECK_MAX) {
    const emails = file.people.slice(i, i + IMPORT_CHECK_MAX).map((p) => p.email);
    const result = await check({ mode: file.mode, emails }).catch(() => null);
    if (!result?.success || !result.data) {
      return { would: null, error: result?.error ?? UNREACHABLE };
    }
    would.unchanged += result.data.unchanged;
    would.leftOut += result.data.leftOut;
  }
  return { would, error: null };
}
