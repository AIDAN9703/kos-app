import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { normalizeIcalUrl } from "../ical";
import { getBoatCalendarFacts } from "../queries/busy-time.reads";
import { insertExternalCalendar } from "../queries/imported-events.writes";
import { assertMayManageCalendars } from "./busy-steps";
import { syncAfterCommit } from "./calendar-steps";

/**
 * Adds an iCal feed to import for the boat. Staff with boat:edit, or the
 * boat's owner account (PORTALS 4.2). A webcal://
 * link is stored as https://. The first sync runs right after commit; the
 * calendar's row then shows how it went.
 */
export const addExternalCalendar: UseCase<
  { boatId: string; name: string; icalUrl: string },
  { id: string }
> = async (ctx, input) => {
  const name = input.name.trim();
  const icalUrl = normalizeIcalUrl(input.icalUrl);
  if (!name || !icalUrl) {
    throw new InvalidFields({
      ...(name ? {} : { name: ["Give the calendar a name."] }),
      ...(icalUrl
        ? {}
        : { icalUrl: ["Enter an iCal link that starts with https:// or webcal://."] }),
    });
  }
  const boat = await getBoatCalendarFacts(ctx.tx, input.boatId);
  if (!boat) throw new AccessDenied("That boat isn't there.", 404);
  assertMayManageCalendars(ctx.actor, boat.ownerAccountId);

  const { id } = await insertExternalCalendar(ctx.tx, { boatId: boat.boatId, name, icalUrl });
  await logEvent(ctx, {
    boatId: boat.boatId,
    type: EVENT_TYPES.BOAT_SETTINGS_CHANGED,
    summary: `Calendar import added: ${name}`,
    data: { calendarId: id },
  });
  syncAfterCommit(ctx, id);
  return { id };
};
