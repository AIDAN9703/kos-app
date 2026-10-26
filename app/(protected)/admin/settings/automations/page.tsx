import { AutomationsList } from "@/features/settings/components/AutomationsList";
import { SettingsTabs } from "@/features/settings/components/SettingsTabs";
import { listAutomations } from "@/features/settings/automations.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

export const dynamic = "force-dynamic";

/** Settings > Automations: each scheduled job's last run, read-only. */
export default async function AutomationsPage() {
  const jobs = await listAutomations();
  return (
    <GlassPage compact>
      <GlassHeader title="Settings" />
      <SettingsTabs />
      <AutomationsList jobs={jobs} />
    </GlassPage>
  );
}
