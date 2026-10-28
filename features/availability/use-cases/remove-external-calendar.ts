import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getBoatCalendarFacts } from "../queries/busy-time.reads";
import { assertMayManageCalendars } from "./busy-steps";
import { deleteExternalCalendar, lockExternalCalendar } from "../queries/imported-events.writes";

/** Removes an imported calendar and its events (they cascade). Staff with boat:edit, or the boat's owner account. */
export const removeExternalCalendar: UseCase<{ calendarId: string }, void> = async (ctx, input) => {
  const calendar = await lockExternalCalendar(ctx.tx, input.calendarId);
  if (!calendar) throw new AccessDenied("That calendar isn't there.", 404);
  const boat = await getBoatCalendarFacts(ctx.tx, calendar.boatId);
  if (!boat) throw new AccessDenied("That calendar isn't there.", 404);
  assertMayManageCalendars(ctx.actor, boat.ownerAccountId);
  await deleteExternalCalendar(ctx.tx, calendar.id);
  await logEvent(ctx, {
    boatId: calendar.boatId,
    type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    summary: `Calendar import removed: ${calendar.name}`,
    data: { calendarId: calendar.id },
  });
};
