import type { StaffViewer } from "@/features/trips/domain/staff-scope";
import type { GridItem } from "./fleet-calendar";

/**
 * The Calendar as a broker sees it (PORTALS 5.1, 13.4): the same grid, but
 * only their own trips (and those trips' holds) carry a guest and open.
 * Everything else, anyone else's trip or hold, unassigned ones and checkouts
 * included, every block and every imported event, is just "Busy" for its
 * hours: no guest, number, link, status, note, summary or row id (it goes
 * by `busyId`). Admins see it all.
 */
export function scopeGridItem(
  item: GridItem,
  viewer: StaffViewer,
  /** The trips the viewer may open (openableTrips). */
  opens: ReadonlySet<string>,
  /** The id a Busy item goes by, unique in the Calendar: never the hidden row's own. */
  busyId: string
): GridItem {
  if (viewer.viewAll) return item;
  if (item.tripId && opens.has(item.tripId)) return item;
  return {
    id: busyId,
    boatId: item.boatId,
    kind: "busy",
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    tripId: null,
    tripRef: null,
    guestName: null,
    busyKind: null,
    note: null,
    clash: false,
  };
}
