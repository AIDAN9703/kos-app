import { notFound } from "next/navigation";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { OwnerCharterPage } from "@/features/owner-dashboard/components/OwnerCharterPage";
import { getOwnerAnswerPage } from "@/features/trips/owner-answer.data";
import { GlassPage } from "@/shared/admin/components/glass";
import { AccessDenied } from "@/shared/lib/errors";

/**
 * Where every request text and email lands (PORTALS 7.3, 9.11): the charter
 * page in answer mode, no login. The token is the key; an old, replaced or
 * bad link is a 404 with KOS's phone. Pay never shows here: every recipient
 * of the email has the same link, managers too (4.3).
 */
export default async function AnswerLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await getOwnerAnswerPage(token).catch((error: unknown) => {
    if (error instanceof AccessDenied && error.status === 404) notFound();
    throw error;
  });
  return (
    <GlassPage backdrop={view.boatImage} compact>
      <OwnerCharterPage view={view} frame={{ kind: "link", token }} kosPhone={KOS_CONTACT_PHONE} />
    </GlassPage>
  );
}
