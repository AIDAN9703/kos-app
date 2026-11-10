import type { Metadata } from "next";
import { getInbox } from "@/features/chat/chat.data";
import { TeamMessages } from "@/features/chat/components/TeamMessages";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

export const metadata: Metadata = { title: "Messages · Admin" };

/**
 * Messages (PORTALS 3.6): every trip a guest or the team has written on,
 * newest first, with what's awaiting a reply and what the team hasn't
 * read. Each opens its conversation beside the inbox.
 */
export default async function AdminMessagesPage() {
  const inbox = await getInbox("team");
  return (
    <GlassPage fill>
      <GlassHeader title="Messages" />
      <TeamMessages
        inbox={inbox}
        readAt={new Date()}
        base="/admin/messages"
        tripsBase="/admin/trips"
      />
    </GlassPage>
  );
}
