import { DEFAULT_SLOT_LENGTH, DEFAULT_START_MINUTE, type SlotLength } from "@/features/availability/domain/slot";
import type { SlotQuery } from "@/features/availability/fleet.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { PreferredTimeOfDay, RegionId } from "@/shared/domain/values";

/**
 * What a lead asked for, as Find a free boat's slot (PORTALS 9.3, the lead
 * face's Free boats): their date, a start for the time of day they gave, the
 * length they asked for and their group. Null until they give a date. Pure.
 */

/** Where a time of day starts: morning as a new trip does, then 2 PM and 6 PM. */
const START_MINUTES: Record<PreferredTimeOfDay, number> = {
  MORNING: DEFAULT_START_MINUTE,
  AFTERNOON: 14 * 60,
  EVENING: 18 * 60,
  FLEXIBLE: DEFAULT_START_MINUTE,
};

export function leadSlot(l: {
  preferredDate: LocalDate | null;
  preferredTimeOfDay: PreferredTimeOfDay | null;
  durationHours: number | null;
  durationDays: number | null;
  guestCount: number | null;
  regionId: RegionId | null;
}): SlotQuery | null {
  if (!l.preferredDate) return null;
  const length: SlotLength =
    l.durationDays !== null && l.durationDays > 0
      ? "day"
      : l.durationHours !== null && l.durationHours >= 1 && l.durationHours <= 23
        ? l.durationHours
        : DEFAULT_SLOT_LENGTH;
  return {
    date: l.preferredDate,
    startMinute: l.preferredTimeOfDay ? START_MINUTES[l.preferredTimeOfDay] : DEFAULT_START_MINUTE,
    length,
    guests: l.guestCount !== null && l.guestCount > 0 ? l.guestCount : 1,
    regionId: l.regionId,
  };
}
