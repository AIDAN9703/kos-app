import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { getBoatCatalog } from "@/features/boat-catalog/boat-catalog.data";
import { listBoats } from "@/features/boats/boat.data";
import { AdminBoatFilter } from "@/features/boats/components/AdminBoatFilter";
import { AdminBoatTablePagination } from "@/features/boats/components/AdminBoatTablePagination";
import { AdminBoatsTable } from "@/features/boats/components/AdminBoatsTable";
import { NewBoatSheet } from "@/features/boats/components/NewBoatSheet";
import { boatSearchParamsCache } from "@/features/boats/searchParams";
import { listOwnerAccountOptions } from "@/features/owner-accounts/owner-accounts.data";
import { getRegionChoices } from "@/features/settings/regions.data";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassPage } from "@/shared/admin/components/glass";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { can, requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Boats · Admin" };

/** The fleet, with the ops filters and the New boat sheet (PORTALS 9.8, wave 3). */
export default async function BoatsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { user } = await requirePage(...ADMIN_PAGE_ACCESS.boats);
  const params = await boatSearchParamsCache.parse(searchParams);

  const [result, owners, regions, catalog] = await Promise.all([
    listBoats({
      search: params.search || undefined,
      active: params.active ?? undefined,
      // "No region" wins over a region also in the address, as the filter shows it.
      regionId: params.noRegion ? undefined : (params.region ?? undefined),
      noRegion: params.noRegion ?? undefined,
      ownerAccountId: params.owner && isUuid(params.owner) ? params.owner : undefined,
      noRate: params.noRate ?? undefined,
      page: params.page,
      limit: params.limit,
    }),
    listOwnerAccountOptions(),
    getRegionChoices(),
    getBoatCatalog(),
  ]);

  return (
    <GlassPage fill>
      <AdminListShell
        toolbar={
          <AdminBoatFilter
            owners={owners}
            regions={regions}
            regionsWithBoats={result.regionsWithBoats}
          />
        }
        pagination={
          <AdminBoatTablePagination
            totalCount={result.totalCount}
            totalPages={result.totalPages}
            page={result.page}
            limit={result.limit}
          />
        }
      >
        <AdminBoatsTable
          boats={result.boats}
          columns={result.columns}
          regions={regions}
          canEdit={can(user, { boat: ["edit"] })}
        />
      </AdminListShell>
      <NewBoatSheet catalog={catalog} owners={owners} regions={regions} />
    </GlassPage>
  );
}
