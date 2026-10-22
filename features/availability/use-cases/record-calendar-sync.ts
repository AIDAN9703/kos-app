import type { UseCase } from "@/shared/lib/use-case";
import type { CalendarEvent } from "../ical";
import {
  lockExternalCalendar,
  replaceCalendarEvents,
  updateExternalCalendar,
} from "../queries/imported-events.writes";

/**
 * The second half of a sync (syncExternalCalendarFlow): stores what the fetch
 * found. Events replace the calendar's old ones in this one transaction, so
 * the boat's imported dates are never briefly empty. A failure keeps the old
 * events (the import fails closed) and records the error. A calendar paused
 * or removed while it was being fetched is left alone: returns null.
 */
export const recordCalendarSync: UseCase<
  { calendarId: string; result: { events: CalendarEvent[] } | { error: string } },
  { boatId: string; eventCount: number | null } | null
> = async (ctx, input) => {
  const calendar = await lockExternalCalendar(ctx.tx, input.calendarId);
  if (!calendar || !calendar.enabled) return null;
  if ("error" in input.result) {
    await updateExternalCalendar(ctx.tx, calendar.id, {
      lastSyncedAt: ctx.now,
      lastError: input.result.error,
    });
    return { boatId: calendar.boatId, eventCount: null };
  }
  const eventCount = await replaceCalendarEvents(
    ctx.tx,
    calendar.id,
    calendar.boatId,
    input.result.events
  );
  await updateExternalCalendar(ctx.tx, calendar.id, { lastSyncedAt: ctx.now, lastError: null });
  return { boatId: calendar.boatId, eventCount };
};
