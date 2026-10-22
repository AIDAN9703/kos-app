import { logEvent } from "@/features/history/log";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { deleteExternalCalendar, lockExternalCalendar } from "../queries/imported-events.writes";

/** Removes an imported calendar and its events (they cascade). Staff with boat:edit. */
export const removeExternalCalendar: UseCase<{ calendarId: string }, void> = async (ctx, input) => {
  requireActorCan(ctx.actor, { boat: ["edit"] });
  const calendar = await lockExternalCalendar(ctx.tx, input.calendarId);
  if (!calendar) throw new AccessDenied("That calendar isn't there.", 404);
  await deleteExternalCalendar(ctx.tx, calendar.id);
  await logEvent(ctx, {
    boatId: calendar.boatId,
    type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    summary: `Calendar import removed: ${calendar.name}`,
    data: { calendarId: calendar.id },
  });
};
