"use client";

import type { BlockDoor } from "@/features/availability/components/BlockDatesDialog";
import type { GridItem } from "@/features/availability/domain/fleet-calendar";
import type { ExternalCalendarRow } from "@/features/boats/boat-calendar.types";
import { BoatCalendarPanel, type BoatCalendarDoors } from "@/features/boats/components/boat-page/BoatCalendarPanel";
import { monthParam } from "@/features/boats/domain/boat-page";
import type { LocalDate } from "@/shared/domain/local-time";
import {
  blockMyDatesAction,
  connectMyCalendarAction,
  removeMyCalendarAction,
  setMyCalendarEnabledAction,
  syncMyCalendarAction,
  unblockMyDatesAction,
} from "../owner.actions";
import { OWNER_BLOCK_OPTIONS } from "../owner-presentation";

/** The owner's block sheet: Using it, Maintenance or Blocked, through the owner door. */
export const OWNER_BLOCK_DOOR: BlockDoor = { save: blockMyDatesAction, kinds: OWNER_BLOCK_OPTIONS };

/**
 * The owner's boat Calendar tab (PORTALS 4.2): the staff boat page's month
 * grid and Connect a calendar, through the owner portal's doors. Trips open
 * the owner's charter page; there are no guest names on it.
 */
export function OwnerBoatCalendar({
  boatId,
  boatName,
  timezone,
  days,
  items,
  today,
  calendars,
}: {
  boatId: string;
  boatName: string;
  timezone: string;
  days: LocalDate[];
  items: GridItem[];
  today: LocalDate;
  calendars: ExternalCalendarRow[];
}) {
  const doors: BoatCalendarDoors = {
    tripHref: (item) => (item.tripId ? `/owner/charters/${item.id}` : null),
    monthHref: (month) => `/owner/boats/${boatId}?tab=calendar&month=${monthParam(month)}`,
    removeBlock: unblockMyDatesAction,
    block: OWNER_BLOCK_DOOR,
    imports: {
      add: connectMyCalendarAction,
      sync: syncMyCalendarAction,
      setEnabled: setMyCalendarEnabledAction,
      remove: removeMyCalendarAction,
    },
  };
  return (
    <BoatCalendarPanel
      boatId={boatId}
      boatName={boatName}
      timezone={timezone}
      days={days}
      items={items}
      today={today}
      canBlock
      calendars={calendars}
      feed={null}
      doors={doors}
    />
  );
}
