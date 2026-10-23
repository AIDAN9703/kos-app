import type { ReactNode } from "react";
import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { can, getSession } from "@/shared/lib/utils/auth-utils";
import {
  attentionFlagsFor,
  boardSearchParamsCache,
  toBoardFilters,
  type BoardSearchParams,
} from "../../board.searchParams";
import { getAssignableStaff, getBoardCounts, getTripsBoard } from "../../trips-board.data";
import { NewTripButton } from "./NewTripButton";
import { TripsBoard } from "./TripsBoard";
import { TripsBoardPagination } from "./TripsBoardPagination";
import { TripsBoardToolbar } from "./TripsBoardToolbar";

/**
 * The trips board, for the admin area and the broker portal. Both read the
 * same doors: a broker gets their own trips plus the unassigned ones, can
 * claim but not assign, and opens trips under /brokers/trips.
 *
 * The admin board also hosts the month calendar (?view=calendar&month=, the
 * old Bookings calendar's URL): a page that passes `calendar` gets the
 * Table/Calendar pills, and the calendar renders in the table's place.
 */
export async function TripsBoardScreen({
  portal,
  searchParams,
  calendar,
}: {
  portal: "admin" | "broker";
  searchParams: Promise<SearchParams>;
  /** The calendar for the board's URL state (admins only). */
  calendar?: (params: BoardSearchParams) => ReactNode;
}) {
  const params = await boardSearchParamsCache.parse(searchParams);
  const filters = toBoardFilters(params, new Date());
  const session = await getSession();
  // The layout already let them in; the doors check again.
  const viewerId = session?.user.id ?? "";
  const canAssign = portal === "admin" && session !== null && can(session.user, { trip: ["assign"] });
  const basePath = portal === "admin" ? "/admin/trips" : "/brokers/trips";
  // The door leaves these off the rows too; this only decides what the filter offers.
  const attentionFlags = attentionFlagsFor(session !== null && can(session.user, { trip: ["view-economics"] }));
  const showViews = portal === "admin" && calendar !== undefined;
  const showCalendar = showViews && params.view === "calendar";

  // The calendar loads its own month; the table, one page.
  const [board, counts, staff] = await Promise.all([
    showCalendar ? null : getTripsBoard(filters),
    getBoardCounts(),
    canAssign ? getAssignableStaff() : Promise.resolve([]),
  ]);

  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader title={portal === "admin" ? "Trips" : "My trips"} actions={<NewTripButton basePath={basePath} />} />
            <TripsBoardToolbar
              counts={counts}
              staff={staff}
              attentionFlags={attentionFlags}
              showViews={showViews}
            />
          </>
        }
        pagination={
          board ? <TripsBoardPagination total={board.total} page={filters.page} limit={filters.pageSize} /> : undefined
        }
      >
        {board ? (
          <TripsBoard rows={board.rows} basePath={basePath} viewerId={viewerId} staff={staff} canAssign={canAssign} />
        ) : (
          calendar?.(params)
        )}
      </AdminListShell>
    </GlassPage>
  );
}
