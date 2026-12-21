import type { SearchParams } from "nuqs/server";
import { getPipeline, getPipelineChoices } from "@/features/pipeline/pipeline.data";
import { pipelineSearchParamsCache } from "@/features/pipeline/pipeline.searchParams";
import { getRegionChoices } from "@/features/settings/regions.data";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassPage } from "@/shared/admin/components/glass";
import { getAssignChoices } from "../../trips-board.data";
import type { StaffPortal } from "../../staff-portal";
import { TripsList } from "./TripsList";
import { TripsListPagination } from "./TripsListPagination";
import { TripsListToolbar } from "./TripsListToolbar";

/**
 * Trips (PORTALS 9.2), the one place leads and trips live, each in its own
 * table: the leads over the trips, which have the lanes and the pages. The
 * admin's /admin/trips and the broker portal's /brokers both read the same
 * door. A broker gets only their own leads and trips, so no whose pills and
 * no Assigned column (nothing to claim or assign; an admin's shows
 * "Broker" beside a broker), never sees KOS keeps, and opens rows under
 * /brokers. The broker portal shows a broker's list to an
 * admin too (staff-portal.ts).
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
  const [assign, choices, regions] = await Promise.all([
    canAssign ? getAssignChoices() : Promise.resolve(null),
    getPipelineChoices(portal),
    getRegionChoices(),
  ]);
  const admins = assign?.admins ?? [];
  // What narrows the list, so an empty one says why: the Filters (their chips) and whose (admins).
  const narrowed = {
    filters: Boolean(
      params.waiting ||
        params.staff ||
        params.region ||
        params.source ||
        params.boat ||
        params.owner ||
        params.time
    ),
    scope: asAdmin ? params.scope : null,
  };

  return (
    <GlassPage fill>
      <AdminListShell
        toolbar={
          <TripsListToolbar
            portal={portal}
            counts={vm.counts}
            lane={vm.lane}
            newHref={vm.canCreate ? `${vm.tripsBase}/new` : null}
            staff={[...admins, ...choices.brokers]}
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
          staff={admins}
          canAssign={canAssign}
          movesBrokers={vm.movesBrokers}
          showKosKeeps={asAdmin && vm.showKosKeeps}
        />
      </AdminListShell>
    </GlassPage>
  );
}
