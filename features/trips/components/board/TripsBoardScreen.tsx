import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { getRegionChoices } from "@/features/settings/regions.data";
import { can, getSession } from "@/shared/lib/utils/auth-utils";
import {
  attentionFlagsFor,
  boardSearchParamsCache,
  toBoardFilters,
} from "../../board.searchParams";
import { getAssignableStaff, getBoardCounts, getTripsBoard } from "../../trips-board.data";
import { NewTripButton } from "./NewTripButton";
import { TripsBoard } from "./TripsBoard";
import { TripsBoardPagination } from "./TripsBoardPagination";
import { TripsBoardToolbar } from "./TripsBoardToolbar";
import { TripsLeadsSwitch } from "./TripsLeadsSwitch";

/**
 * The trips board, for the admin area and the broker portal. Both read the
 * same doors: a broker gets their own trips plus the unassigned ones, can
 * claim but not assign, and opens trips under /brokers/trips. The admin
 * board has the Trips · Leads switch at the top (leads live under Trips
 * until wave 2); its month calendar is the Calendar pill now.
 */
export async function TripsBoardScreen({
  portal,
  searchParams,
}: {
  portal: "admin" | "broker";
  searchParams: Promise<SearchParams>;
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

  const [board, counts, staff, regions] = await Promise.all([
    getTripsBoard(filters),
    getBoardCounts(),
    canAssign ? getAssignableStaff() : Promise.resolve([]),
    getRegionChoices(),
  ]);

  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader
              title={portal === "admin" ? "Trips" : "My trips"}
              actions={
                <>
                  {portal === "admin" ? <TripsLeadsSwitch active="trips" /> : null}
                  <NewTripButton basePath={basePath} />
                </>
              }
            />
            <TripsBoardToolbar counts={counts} staff={staff} attentionFlags={attentionFlags} regions={regions} />
          </>
        }
        pagination={<TripsBoardPagination total={board.total} page={filters.page} limit={filters.pageSize} />}
      >
        <TripsBoard rows={board.rows} basePath={basePath} viewerId={viewerId} staff={staff} canAssign={canAssign} />
      </AdminListShell>
    </GlassPage>
  );
}
