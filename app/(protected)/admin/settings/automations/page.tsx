import type { Metadata } from "next";
import { AutomationsList } from "@/features/settings/components/AutomationsList";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { listAutomations } from "@/features/settings/automations.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Automations · Settings · Admin" };

export const dynamic = "force-dynamic";

/** Settings > Automations: each scheduled job's last run, read-only. */
export default async function AutomationsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const { jobs, scheduled } = await listAutomations();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader title="Automations" />
        <AutomationsList jobs={jobs} scheduled={scheduled} />
      </SectionFrame>
    </GlassPage>
  );
}
