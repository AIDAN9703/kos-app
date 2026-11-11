import { getFleetCalendar } from "@/features/availability/fleet-calendar.data";
import { findFreeBoats } from "@/features/availability/free-boats.data";
import type { FreeBoatsResult } from "@/features/availability/fleet.types";
import { getRegionChoices } from "@/features/settings/regions.data";
import { AccessDenied, UserFacingError } from "@/shared/lib/errors";
import type { StaffPortal } from "../../staff-portal";
import { pageError } from "@/shared/lib/utils/page-errors";
import { CalendarView } from "./CalendarView";
import type { calendarSearchParamsCache } from "./calendar-search-params";

type Params = Awaited<ReturnType<typeof calendarSearchParamsCache.parse>>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A real calendar day, or null: a mangled ?from= or ?date= is ignored, not an error. */
function day(value: string | null): string | null {
  if (!value || !DAY.test(value)) return null;
  const t = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === value ? value : null;
}

/**
 * The Calendar pill (PORTALS 9.5): Find a free boat on top, then the boats ×
 * days grid. With Find on (?date=), the free boats show as cards with their
 * prices (the one home for them); the grid keeps every boat, and a free day
 * clicked starts a trip at Find's time, length and group. The admin's
 * /admin/calendar and the broker portal's /brokers/calendar (5.1): the doors
 * scope it to the viewer, as the portal shows it (a broker's Calendar under
 * /brokers, even for an admin).
 */
export async function FleetCalendarScreen({
  params,
  portal,
  path,
}: {
  params: Params;
  portal: StaffPortal;
  /** This page's address, to come back to after signing in. */
  path: string;
}) {
  const findDate = day(params.date);
  const owner = params.owner && UUID.test(params.owner) ? params.owner : null;

  let find: FreeBoatsResult | null = null;
  let findError: string | null = null;
  if (findDate) {
    try {
      find = await findFreeBoats(
        {
          date: findDate,
          start: params.at ?? "10:00",
          length: params.len ?? "4",
          guests: params.guests ?? 2,
          regionId: params.region,
          ownerAccountId: owner,
          size: params.size,
        },
        portal
      );
    } catch (error) {
      if (error instanceof AccessDenied) pageError(path)(error);
      if (!(error instanceof UserFacingError))
        console.error("[Calendar] Find a free boat failed", error);
      findError = error instanceof UserFacingError ? error.message : "Couldn't find free boats.";
    }
  }

  const [vm, regions] = await Promise.all([
    getFleetCalendar(
      {
        from: day(params.from),
        range: params.range,
        regionId: params.region,
        ownerAccountId: owner,
        size: params.size,
        boatIds: null,
      },
      portal
    ).catch(pageError(path)),
    getRegionChoices(),
  ]);

  return <CalendarView vm={vm} find={find} findError={findError} regions={regions} />;
}
