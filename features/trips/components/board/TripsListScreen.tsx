import type { SearchParams } from "nuqs/server";
import { getPipeline, getPipelineChoices } from "@/features/pipeline/pipeline.data";
import { pipelineSearchParamsCache } from "@/features/pipeline/pipeline.searchParams";
import { getRegionChoices } from "@/features/settings/regions.data";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassPage } from "@/shared/admin/components/glass";
import { getAssignableStaff } from "../../trips-board.data";
import type { StaffPortal } from "../../staff-portal";
import { TripsList } from "./TripsList";
import { TripsListPagination } from "./TripsListPagination";
import { TripsListToolbar } from "./TripsListToolbar";

/**
 * Trips (PORTALS 9.2), the one place leads and trips live, each in its own
 * table: the leads over the trips, which have the lanes and the pages. The
 * admin's /admin/trips and the broker portal's /brokers both read the same
 * door; a broker gets their own leads and trips plus the unassigned ones,
 * claims but doesn't assign, never sees KOS keeps, and opens rows under
 * /brokers. The broker portal shows a broker's list to an admin too: no KOS
 * keeps and no assigning from the row (staff-portal.ts).
 */
export async function TripsListScreen({
  portal,
  searchParams,
}: {
  portal: StaffPortal;
  searchParams: Promise<SearchParams>;
}) {
  const params = await pipelineSearchParamsCache.parse(searchParams);
  const vm = await getPipeline(params, portal);
  const asAdmin = portal === "admin";
  const canAssign = asAdmin && vm.canAssign;
  const [staff, choices, regions] = await Promise.all([
    canAssign ? getAssignableStaff() : Promise.resolve([]),
    getPipelineChoices(portal),
    getRegionChoices(),
  ]);
  // What narrows the list, so an empty one says why: the Filters (their chips) and whose.
  const narrowed = {
    filters: Boolean(
      params.waiting ||
        params.staff ||
        params.region ||
        params.channel ||
        params.boat ||
        params.owner ||
        params.time
    ),
    scope: params.scope,
  };

  return (
    <GlassPage fill>
      <AdminListShell
        toolbar={
          <TripsListToolbar
            portal={portal}
            counts={vm.counts}
            lane={vm.lane}
            newHref={`${vm.tripsBase}/new`}
            staff={staff}
            regions={regions}
            choices={choices}
          />
        }
        pagination={<TripsListPagination total={vm.total} page={vm.page} limit={vm.pageSize} />}
      >
        <TripsList
          rows={vm.rows}
          leads={vm.leads}
          leadTotal={vm.leadTotal}
          leadView={vm.leadView}
          lane={vm.lane}
          search={vm.search}
          narrowed={narrowed}
          viewerId={vm.viewerId}
          staff={staff}
          canAssign={canAssign}
          showKosKeeps={asAdmin && vm.showKosKeeps}
        />
      </AdminListShell>
    </GlassPage>
  );
}
