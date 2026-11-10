import type { Metadata } from "next";
import { getInbox } from "@/features/chat/chat.data";
import { TeamMessages } from "@/features/chat/components/TeamMessages";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

export const metadata: Metadata = { title: "Messages · Broker portal" };

/**
 * The broker's Messages (PORTALS 5.1): the trips assigned to them that a
 * guest or the team has written on, newest first, with what's awaiting a
 * reply and what the team hasn't read. Each opens its conversation beside
 * the inbox in the broker portal.
 */
export default async function BrokerMessagesPage() {
  const inbox = await getInbox("assigned").catch(pageError("/brokers/messages"));
  return (
    <GlassPage fill>
      <GlassHeader title="Messages" />
      <TeamMessages
        inbox={inbox}
        readAt={new Date()}
        base="/brokers/messages"
        tripsBase="/brokers/trips"
      />
    </GlassPage>
  );
}
