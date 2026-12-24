import type { Metadata } from "next";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { briefFrom } from "@/features/marketing/components/studio/brief";
import { IdeaStudio } from "@/features/marketing/components/studio/IdeaStudio";
import { getStudioPage } from "@/features/marketing/studio.data";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { requirePage } from "@/shared/lib/utils/auth-utils";
import { oneParam } from "@/shared/lib/utils/page-errors";

export const metadata: Metadata = { title: "Idea Studio · Marketing · Admin" };

/**
 * Marketing > Idea Studio: ideas for social posts and email campaigns, written from the fleet, the
 * offers and what KOS has sent and posted. ?date= (the calendar), ?kind= and ?offer= (New campaign)
 * start the brief.
 */
export default async function IdeaStudioPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.campaigns);
  const [query, studio] = await Promise.all([searchParams, getStudioPage()]);
  const readAt = new Date();
  const asked = {
    date: oneParam(query.date),
    kind: oneParam(query.kind),
    offer: oneParam(query.offer),
  };
  return (
    <GlassPage>
      <SectionFrame area={ADMIN_MARKETING_AREA}>
        <GlassHeader title="Idea Studio" />
        <IdeaStudio page={studio} start={briefFrom(asked, studio, readAt)} readAt={readAt} />
      </SectionFrame>
    </GlassPage>
  );
}
