import type { Metadata } from "next";
import { getInbox } from "@/features/chat/chat.data";
import { GuestInboxList } from "@/features/chat/components/GuestInboxList";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PROFILE_MESSAGES_HREF } from "@/shared/lib/constants/navigation-data";

export const metadata: Metadata = { title: "Messages" };

/**
 * Messages: the guest's trips with messages or updates from the KOS team,
 * newest first. From 1024px it opens the newest conversation beside the
 * list (GuestInboxList).
 */
export default async function MyMessagesPage() {
  await requireSessionFor(PROFILE_MESSAGES_HREF);
  const inbox = await getInbox("guest");
  return <GuestInboxList inbox={inbox} readAt={new Date()} />;
}
