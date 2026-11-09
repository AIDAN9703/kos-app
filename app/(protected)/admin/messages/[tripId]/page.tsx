import type { Metadata } from "next";
import { getInbox, getThread } from "@/features/chat/chat.data";
import { TeamConversation } from "@/features/chat/components/TeamConversation";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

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
  const { tripId } = await params;
  const [inbox, thread] = await Promise.all([getInbox("team"), getThread(tripId, "team")]).catch(
    pageError(`/admin/messages/${encodeURIComponent(tripId)}`)
  );
  return (
    <GlassPage fill>
      <GlassHeader back="/admin/messages" title="Messages" />
      <TeamConversation
        inbox={inbox}
        thread={thread}
        readAt={thread.readAt}
        base="/admin/messages"
        tripsBase="/admin/trips"
      />
    </GlassPage>
  );
}
