import type { SearchParams } from "nuqs/server";
import { getPipeline, getPipelineChoices } from "@/features/pipeline/pipeline.data";
import { pipelineSearchParamsCache } from "@/features/pipeline/pipeline.searchParams";
import { getRegionChoices } from "@/features/settings/regions.data";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassPage } from "@/shared/admin/components/glass";
import { getAssignableStaff } from "../../trips-board.data";
import { TripsList } from "./TripsList";
import { TripsListPagination } from "./TripsListPagination";
import { TripsListToolbar } from "./TripsListToolbar";

/**
 * Trips (PORTALS 9.2), the one place leads and trips live: the admin's
 * /admin/trips and the broker portal's /brokers. Both read the same door; a
 * broker gets their own leads and trips plus the unassigned ones, claims but
 * doesn't assign, never sees KOS keeps, and opens rows under /brokers.
 */
export async function TripsListScreen({
  portal,
  searchParams,
}: {
  portal: "admin" | "broker";
  searchParams: Promise<SearchParams>;
}) {
  const params = await pipelineSearchParamsCache.parse(searchParams);
  const vm = await getPipeline(params, portal);
  const [staff, choices, regions] = await Promise.all([
    vm.canAssign ? getAssignableStaff() : Promise.resolve([]),
    getPipelineChoices(),
    getRegionChoices(),
  ]);

  return (
    <GlassPage fill compact>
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
          lane={vm.lane}
          search={vm.search}
          viewerId={vm.viewerId}
          staff={staff}
          canAssign={vm.canAssign}
          showKosKeeps={vm.showKosKeeps}
        />
      </AdminListShell>
    </GlassPage>
  );
}
