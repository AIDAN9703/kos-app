import type { Metadata } from "next";
import { AutomationsList } from "@/features/settings/components/AutomationsList";
import { SettingsFrame } from "@/features/settings/components/SettingsFrame";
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
      <SettingsFrame>
        <GlassHeader title="Automations" />
        <AutomationsList jobs={jobs} scheduled={scheduled} />
      </SettingsFrame>
    </GlassPage>
  );
}
