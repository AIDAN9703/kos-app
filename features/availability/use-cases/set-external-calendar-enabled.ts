import { logEvent } from "@/features/history/log";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import {
  lockExternalCalendar,
  replaceCalendarEvents,
  updateExternalCalendar,
} from "../queries/imported-events.writes";
import { syncAfterCommit } from "./calendar-steps";

/**
 * Turns an imported calendar on or off. Staff with boat:edit. Paused, its
 * events are dropped at once, so they stop counting. Resumed, it's synced
 * right after commit. Asking for the state it's already in changes nothing
 * (a resume still re-syncs).
 */
export const setExternalCalendarEnabled: UseCase<
  { calendarId: string; enabled: boolean },
  void
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { boat: ["edit"] });
  const calendar = await lockExternalCalendar(ctx.tx, input.calendarId);
  if (!calendar) throw new AccessDenied("That calendar isn't there.", 404);

  if (calendar.enabled !== input.enabled) {
    await updateExternalCalendar(ctx.tx, calendar.id, { enabled: input.enabled });
    if (!input.enabled) await replaceCalendarEvents(ctx.tx, calendar.id, calendar.boatId, []);
    await logEvent(ctx, {
      boatId: calendar.boatId,
      type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
      summary: `Calendar import ${input.enabled ? "resumed" : "paused"}: ${calendar.name}`,
      data: { calendarId: calendar.id, enabled: input.enabled },
    });
  }
  if (input.enabled) syncAfterCommit(ctx, calendar.id);
};
