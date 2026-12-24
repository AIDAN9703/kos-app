import { Suspense } from "react";
import type { Metadata } from "next";
import { connectionWords } from "@/features/marketing/domain/social-shares";
import { getSocialPublishing } from "@/features/marketing/social-shares.data";
import { AutomationsList } from "@/features/settings/components/AutomationsList";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { listAutomations } from "@/features/settings/automations.data";
import { GlassHeader, GlassPage, GlassPanel } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Automations · Settings · Admin" };

export const dynamic = "force-dynamic";

/** Settings > Automations: whether posts can be published, and each scheduled job's last run. Read-only. */
export default async function AutomationsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const { jobs, scheduled } = await listAutomations();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader title="Automations" />
        <div className="flex flex-col gap-5">
          <GlassPanel>
            <dl className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 text-sm">
              <dt className="font-medium">Social publishing</dt>
              <dd className="text-muted-foreground">
                {/* Buffer is asked each time, and the page doesn't wait for it. */}
                <Suspense fallback="Checking…">
                  <SocialPublishing />
                </Suspense>
              </dd>
            </dl>
          </GlassPanel>
          <AutomationsList jobs={jobs} scheduled={scheduled} />
        </div>
      </SectionFrame>
    </GlassPage>
  );
}

async function SocialPublishing() {
  return connectionWords(await getSocialPublishing());
}
