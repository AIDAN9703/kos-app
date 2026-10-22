import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { cronActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import { listEnabledCalendars } from "../queries/imported-events.reads";
import { flagImportClashes } from "./flag-import-clashes";
import { importExternalCalendar } from "./sync-external-calendar.flow";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Job calendar-sync: every enabled calendar, then flagImportClashes.
 *
 * One calendar at a time, each on its own: a feed that fails is recorded on
 * its calendar and counted, and the rest carry on. Then each boat's clashes
 * are flagged once, failed feeds included (their last good events still
 * count). Owner feeds break now and then, so a failed feed doesn't fail the
 * job; a failed flagging step does.
 */
export async function syncAllExternalCalendarsFlow(now: Date): Promise<JobResult> {
  const actor = cronActor("calendar-sync");
  const calendars = await listEnabledCalendars(db);
  const notes: string[] = [];
  let synced = 0;
  let failed = 0;
  let events = 0;
  for (const calendar of calendars) {
    try {
      const result = await importExternalCalendar(calendar.id, actor, now);
      synced += 1;
      events += result.eventCount;
    } catch (error) {
      failed += 1;
      notes.push(`calendar ${calendar.id}: ${messageOf(error)}`);
    }
  }

  let clashes = 0;
  let flagFailures = 0;
  for (const boatId of new Set(calendars.map((c) => c.boatId))) {
    try {
      clashes += (await runUseCase(flagImportClashes, { boatId }, actor, { now })).flagged;
    } catch (error) {
      flagFailures += 1;
      notes.push(`clashes on boat ${boatId}: ${messageOf(error)}`);
    }
  }

  return {
    ok: flagFailures === 0,
    counts: { calendars: calendars.length, synced, failed, events, clashes, flagFailures },
    ...(notes.length > 0 ? { notes } : {}),
  };
}
