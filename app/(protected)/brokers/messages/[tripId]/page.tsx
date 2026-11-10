import type { Metadata } from "next";
import { getInbox, getThread } from "@/features/chat/chat.data";
import { TeamMessages } from "@/features/chat/components/TeamMessages";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

export const metadata: Metadata = { title: "Messages · Broker portal" };

/**
 * One of the broker's trips' conversation beside their inbox (PORTALS
 * 5.1). A trip that isn't theirs is not found.
 */
export default async function BrokerConversationPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const [inbox, thread] = await Promise.all([
    getInbox("assigned"),
    getThread(tripId, "team"),
  ]).catch(pageError(`/brokers/messages/${encodeURIComponent(tripId)}`));
  return (
    <GlassPage fill>
      <GlassHeader title="Messages" />
      <TeamMessages
        inbox={inbox}
        thread={thread}
        readAt={thread.readAt}
        base="/brokers/messages"
        tripsBase="/brokers/trips"
      />
    </GlassPage>
  );
}
