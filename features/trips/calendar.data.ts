import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { listBusy, type BusyRow } from "@/features/availability/queries/busy-time.reads";
import {
  findImportClashes,
  type ImportClash,
} from "@/features/availability/queries/imported-events.reads";
import { REGION_IDS } from "@/shared/domain/values";
import { InvalidFields, parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import type { CalendarItem } from "./board.types";
import { DEFAULT_TIMEZONE } from "./queries/trip-sql";
import { getBoatRuleFacts } from "./queries/trip-boats.reads";
import { listCalendar } from "./queries/trip-views.reads";

/**
 * The admin calendar (the board's month view, the desk's two weeks, a boat's
 * own calendar): every trip, hold, block and imported event in a range,
 * completed trips included. Every guest's name is on it, so it needs
 * trip:view-all (admins).
 *
 * Next to the items it gives the busy rows behind them (the turnaround pad
 * and a hold's expiry), the imported events that clash with a trip's time,
 * and each boat's time zone, so a chip lands on its boat's own day.
 */

/** The longest range one call may ask for: a month grid with a margin, or a timeGrid year view is refused. */
const MAX_RANGE_DAYS = 100;

const calendarInput = z
  .object({
    from: z.coerce.date(),
    to: z.coerce.date(),
    boatIds: z.array(z.string().uuid()).max(500).optional(),
    boatId: z.string().uuid().optional(),
    regionId: z.enum(REGION_IDS).nullish(),
  })
  .refine((v) => v.to.getTime() > v.from.getTime(), { message: "The range ends before it starts.", path: ["to"] });

export interface StaffCalendar {
  trips: CalendarItem[];
  busy: BusyRow[];
  imports: ImportClash[];
  /** Each boat on the calendar: its region's zone (New York when it has none). */
  timezones: Record<string, string>;
}

/**
 * raw: `{ from, to, boatIds?, boatId?, regionId? }` (dates or ISO strings).
 * `trips` holds every kind of item (TRIP, HOLD, BLOCK, IMPORTED), by start.
 */
export async function getStaffCalendar(raw: unknown): Promise<StaffCalendar> {
  await assertCan({ trip: ["view-all"] });
  const input = parseOrThrow(calendarInput, raw);
  if (input.to.getTime() - input.from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
    throw new InvalidFields({ to: [`Ask for at most ${MAX_RANGE_DAYS} days at a time.`] });
  }
  const range = { from: input.from, to: input.to };
  const boatIds = input.boatId ? [input.boatId, ...(input.boatIds ?? [])] : input.boatIds;

  const items = await listCalendar(db, range, { boatIds, regionId: input.regionId ?? undefined });
  const onCalendar = [...new Set(items.map((i) => i.boatId))];
  const busy = await listBusy(db, onCalendar, range);
  const tripWindows = busy
    .filter((b) => b.tripBoatId !== null)
    .map((b) => ({ boatId: b.boatId, startsAt: b.startsAt, busyUntil: b.busyUntil }));
  const imports = await findImportClashes(db, tripWindows);
  const facts = await getBoatRuleFacts(db, onCalendar);
  const timezones: Record<string, string> = {};
  for (const id of onCalendar) timezones[id] = facts.get(id)?.timezone ?? DEFAULT_TIMEZONE;

  return { trips: items, busy, imports, timezones };
}
