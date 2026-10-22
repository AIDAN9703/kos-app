import "server-only";

import type { BusyRow } from "@/features/availability/queries/busy-time.reads";
import type { ImportClash } from "@/features/availability/queries/imported-events.reads";
import { notImplemented } from "@/shared/lib/errors";
import type { CalendarItem } from "./board.types";

/** The admin calendar: trips, holds, blocks and imports, completed trips included. */
export async function getStaffCalendar(
  _raw: unknown
): Promise<{ trips: CalendarItem[]; busy: BusyRow[]; imports: ImportClash[] }> {
  throw notImplemented("features/trips/calendar.data.ts#getStaffCalendar");
}
