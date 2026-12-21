import type { Metadata } from "next";
import { RegionsList } from "@/features/settings/components/RegionsList";
import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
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
      <GlassHeader title="Settings" />
      <SettingsTabs />
      <RegionsList regions={regions} canEdit={canEdit} />
    </GlassPage>
  );
}
