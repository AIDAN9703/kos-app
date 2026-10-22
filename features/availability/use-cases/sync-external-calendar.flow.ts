import { db } from "@/database/client";
import { systemActor, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { fetchCalendarEvents, syncWindow, type CalendarEvent } from "../ical";
import { getExternalCalendar } from "../queries/imported-events.reads";
import { flagImportClashes } from "./flag-import-clashes";
import { recordCalendarSync } from "./record-calendar-sync";

/**
 * Fetches the feed (outside any transaction), stores its events, then flags new clashes once each.
 *
 * A feed that fails is recorded on the calendar (its old events stay), then
 * thrown as a UserFacingError the admin can read. A paused calendar isn't
 * fetched. Safe to re-run.
 */
export async function syncExternalCalendarFlow(
  calendarId: string
): Promise<{ boatId: string; eventCount: number; clashes: number }> {
  const now = new Date();
  const actor = systemActor("calendar-sync");
  const { boatId, eventCount } = await importExternalCalendar(calendarId, actor, now);
  const { flagged } = await runUseCase(flagImportClashes, { boatId }, actor, { now });
  return { boatId, eventCount, clashes: flagged };
}

/** The import alone, without flagging: the hourly job flags once per boat after all of them. */
export async function importExternalCalendar(
  calendarId: string,
  actor: Actor,
  now: Date
): Promise<{ boatId: string; eventCount: number }> {
  const calendar = await getExternalCalendar(db, calendarId);
  if (!calendar) throw new AccessDenied("That calendar isn't there.", 404);
  if (!calendar.enabled) return { boatId: calendar.boatId, eventCount: 0 };

  let events: CalendarEvent[];
  try {
    events = await fetchCalendarEvents(calendar.icalUrl, syncWindow(now), calendar.timezone);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The sync failed.";
    await runUseCase(recordCalendarSync, { calendarId, result: { error: message } }, actor, {
      now,
    });
    throw new UserFacingError(`Couldn't sync ${calendar.name}: ${message}`);
  }
  const stored = await runUseCase(recordCalendarSync, { calendarId, result: { events } }, actor, {
    now,
  });
  return { boatId: calendar.boatId, eventCount: stored?.eventCount ?? 0 };
}
