import type { Metadata } from "next";
import { getInbox } from "@/features/chat/chat.data";
import { InboxList } from "@/features/chat/components/InboxList";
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
    <GlassPage>
      <GlassHeader title="Messages" />
      <InboxList inbox={inbox} readAt={new Date()} base="/admin/messages" />
    </GlassPage>
  );
}
