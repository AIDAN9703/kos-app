import { redirect } from "next/navigation";
import { myTripHref } from "@/features/profile/trip-presentation";

/**
 * A trip's messages, the link a "new message" email carries: the trip's
 * page, at its Messages. A guest who isn't signed in signs in (by code)
 * first and comes back here, so they still land on the messages.
 */
export default async function TripMessagesLink({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const { tripId } = await params;
  redirect(`${myTripHref(encodeURIComponent(tripId))}#messages`);
}
