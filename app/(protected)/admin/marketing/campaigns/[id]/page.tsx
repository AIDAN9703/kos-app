import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getCampaignEditor } from "@/features/marketing/marketing.data";
import { CampaignEditor } from "@/features/marketing/components/CampaignEditor";
import { GlassPage } from "@/shared/admin/components/glass";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Campaign · Marketing · Admin" };

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const editor = await getCampaignEditor(id);
  if (!editor) notFound();
  return (
    <GlassPage>
      <CampaignEditor
        {...editor}
        myEmail={session.user.email}
        myFirstName={session.user.name?.split(/\s+/)[0] || "there"}
      />
    </GlassPage>
  );
}
