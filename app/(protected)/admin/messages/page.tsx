import type { Metadata } from "next";
import { getInbox } from "@/features/chat/chat.data";
import { TeamMessages } from "@/features/chat/components/TeamMessages";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Messages · Admin" };

/**
 * Messages (PORTALS 3.6): every trip a guest or the team has written on,
 * newest first, with what's awaiting a reply and what the team hasn't
 * read. Each opens its conversation beside the inbox.
 */
export default async function AdminMessagesPage() {
  await requirePage(...ADMIN_PAGE_ACCESS.messages);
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
