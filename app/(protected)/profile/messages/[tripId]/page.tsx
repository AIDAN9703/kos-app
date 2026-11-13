import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { getInbox, getThread } from "@/features/chat/chat.data";
import { GuestConversation } from "@/features/chat/components/GuestConversation";
import { GuestInboxList } from "@/features/chat/components/GuestInboxList";
import { myTripHref } from "@/features/profile/trip-presentation";
import { getMyTrip } from "@/features/trips/my-trips.data";
import { AccessDenied } from "@/shared/lib/errors";

export const metadata: Metadata = { title: "Messages" };

/**
 * One trip's conversation with the KOS team, beside the guest's other
 * conversations: the link a "new message" email carries. A guest who isn't
 * signed in signs in (by code) first and comes back here. A trip that isn't
 * theirs, or not yet (an unverified email, still in checkout), goes to the
 * trip's page, which says what to do, never whether it exists.
 */
export default async function TripConversationPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  const path = encodeURIComponent(tripId);
  await requireSessionFor(`/profile/messages/${path}`);
  const loaded = await Promise.all([
    getInbox("guest"),
    getThread(tripId, "guest"),
    getMyTrip(tripId),
  ]).catch((error: unknown) => {
    if (error instanceof AccessDenied && error.status === 404) return null;
    throw error;
  });
  if (!loaded) redirect(myTripHref(path));
  const [inbox, thread, trip] = loaded;
  return (
    <GuestInboxList inbox={inbox} readAt={thread.readAt} selected={trip.tripId}>
      <GuestConversation trip={trip} thread={thread} />
    </GuestInboxList>
  );
}
