import type { Metadata } from "next";
import { listAddOns } from "@/features/add-ons/add-on.data";
import { addOnSearchParamsCache } from "@/features/add-ons/searchParams";
import { AdminAddOnFilter } from "@/features/add-ons/components/AdminAddOnFilter";
import { AdminAddOnsTable } from "@/features/add-ons/components/AdminAddOnsTable";
import { AdminAddOnTablePagination } from "@/features/add-ons/components/AdminAddOnTablePagination";
import { NewAddOnButton } from "@/features/add-ons/components/NewAddOnButton";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Add-ons · Settings · Admin" };

/** Settings > Add-ons: the catalog boats pick their extras from. */
export default async function AddOnsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.addOns);
  const params = await addOnSearchParamsCache.parse(searchParams);

  const result = await listAddOns({
    search: params.search || undefined,
    category: params.category ?? undefined,
    active: params.active ?? undefined,
    page: params.page,
    limit: params.limit,
  });

  return (
    <GlassPage fill>
      <SectionFrame area={ADMIN_SETTINGS_AREA} fill>
        <AdminListShell
          toolbar={
            <>
              <GlassHeader
                title="Add-ons"
                actions={
                  <NewAddOnButton costs={result.canEditCosts} prices={result.canEditPrices} />
                }
              />
              <AdminAddOnFilter />
            </>
          }
          pagination={
            <AdminAddOnTablePagination
              totalCount={result.totalCount}
              totalPages={result.totalPages}
              page={result.page}
              limit={result.limit}
            />
          }
        >
          <AdminAddOnsTable
            addOns={result.addOns}
            costs={result.canEditCosts}
            prices={result.canEditPrices}
            canDelete={result.canDelete}
          />
        </AdminListShell>
      </SectionFrame>
    </GlassPage>
  );
}
