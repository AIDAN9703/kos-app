import { getInbox } from "@/features/chat/chat.data";
import { GuestInboxList } from "@/features/chat/components/GuestInboxList";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { PageHeader } from "@/features/profile/components/PageHeader";
import { PROFILE_MESSAGES_HREF } from "@/shared/lib/constants/navigation-data";

/** Messages: the guest's trips with messages or updates from the KOS team, newest first. */
export default async function MyMessagesPage() {
  await requireSessionFor(PROFILE_MESSAGES_HREF);
  const inbox = await getInbox("guest");
  return (
    <div className="space-y-8">
      <PageHeader
        title="Messages"
        description="Your conversations with the KOS Yachts team, one for each trip."
      />
      <GuestInboxList inbox={inbox} readAt={new Date()} />
    </div>
  );
}
