import type { Metadata } from "next";
import { RegionsList } from "@/features/settings/components/RegionsList";
import { SettingsFrame } from "@/features/settings/components/SettingsFrame";
import { listRegionsForAdmin } from "@/features/settings/regions.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Regions · Settings · Admin" };

export const dynamic = "force-dynamic";

/** Settings > Regions: where KOS runs trips, each turned on or off. */
export default async function RegionsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const { regions, canEdit } = await listRegionsForAdmin();
  return (
    <GlassPage>
      <SettingsFrame>
        <GlassHeader title="Regions" />
        <RegionsList regions={regions} canEdit={canEdit} />
      </SettingsFrame>
    </GlassPage>
  );
}
