import type { Metadata } from "next";
import { getInbox, getThread } from "@/features/chat/chat.data";
import { TeamMessages } from "@/features/chat/components/TeamMessages";
import { pageError } from "@/shared/lib/utils/page-errors";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Messages · Admin" };

/**
 * One trip's conversation beside the inbox (PORTALS 3.6): the team answers
 * here without leaving Messages. A trip the viewer can't see is not found.
 */
export default async function AdminConversationPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.messages);
  const { tripId } = await params;
  const [inbox, thread] = await Promise.all([getInbox("team"), getThread(tripId, "team")]).catch(
    pageError(`/admin/messages/${encodeURIComponent(tripId)}`)
  );
  return (
    <GlassPage fill>
      <GlassHeader title="Messages" />
      <TeamMessages
        inbox={inbox}
        thread={thread}
        readAt={thread.readAt}
        base="/admin/messages"
        tripsBase="/admin/trips"
      />
    </GlassPage>
  );
}
