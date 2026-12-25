import type { Metadata } from "next";
import { NewRegionButton } from "@/features/settings/components/NewRegionButton";
import { RegionsList } from "@/features/settings/components/RegionsList";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { getRegionsPage } from "@/features/settings/regions.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Regions · Settings · Admin" };

export const dynamic = "force-dynamic";

/** Settings > Regions: where KOS runs trips. Super admins add, edit and switch them. */
export default async function RegionsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const page = await getRegionsPage();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader title="Regions" actions={page.canEdit ? <NewRegionButton /> : null} />
        <RegionsList {...page} />
      </SectionFrame>
    </GlassPage>
  );
}
