import { RegionsList } from "@/features/settings/components/RegionsList";
import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
import { listRegionsForAdmin } from "@/features/settings/regions.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

export const dynamic = "force-dynamic";

/** Settings > Regions: where KOS runs trips, each turned on or off. */
export default async function RegionsPage() {
  const regions = await listRegionsForAdmin();
  return (
    <GlassPage compact>
      <GlassHeader title="Settings" />
      <SettingsTabs />
      <RegionsList regions={regions} />
    </GlassPage>
  );
}
