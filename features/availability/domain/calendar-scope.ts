import type { StaffViewer } from "@/features/trips/domain/staff-scope";
import type { GridItem } from "./fleet-calendar";

/**
 * The Calendar as a broker sees it (PORTALS 5.1, 13.4): the same grid, but
 * only their own and the unassigned trips carry a guest and open. Anyone
 * else's trip or hold reads "Booked" or "Held". A block's note and an
 * imported event's summary are for staff who see every trip; others read
 * the kind of block, or "Imported". Admins see it all.
 */
export function scopeGridItem(
  item: GridItem,
  viewer: StaffViewer,
  /** The trips the viewer may open (openableTrips). */
  opens: ReadonlySet<string>
): GridItem {
  if (viewer.viewAll) return item;
  if (item.kind === "block" || item.kind === "import") return item.note === null ? item : { ...item, note: null };
  if (!item.tripId || opens.has(item.tripId)) return item;
  return { ...item, tripId: null, tripRef: null, guestName: null, notYours: true };
}
