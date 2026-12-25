import type { Metadata } from "next";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { listAutomatedEmails } from "@/features/settings/automated-emails.data";
import { AutomatedEmailsList } from "@/features/settings/components/AutomatedEmailsList";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_SETTINGS_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Automated emails · Settings · Admin" };

/** Settings > Automated emails: what guests, owners and captains get without anyone pressing Send. */
export default async function AutomatedEmailsPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.settings);
  const groups = await listAutomatedEmails();
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_SETTINGS_AREA}>
        <GlassHeader title="Automated emails" />
        <AutomatedEmailsList groups={groups} />
      </SectionFrame>
    </GlassPage>
  );
}
