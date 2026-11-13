import type { Metadata } from "next";
import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { getThread } from "@/features/chat/chat.data";
import { MyTripPage } from "@/features/trips/components/guest/MyTripPage";
import { TripAccessHelp } from "@/features/trips/components/guest/TripAccessHelp";
import { getMyTrip, returnFromCheckout } from "@/features/trips/my-trips.data";
import type { CheckoutReturn, MyTripVM } from "@/features/trips/my-trips.types";
import { AccessDenied } from "@/shared/lib/errors";

export const metadata: Metadata = { title: "Your trip" };

/** The trip and, back from Stripe, what the return found; null when it isn't the guest's. */
async function load(
  id: string,
  paid: string | null
): Promise<{
  trip: MyTripVM;
  checkout: { sessionId: string; result: CheckoutReturn } | null;
} | null> {
  try {
    let checkout: { sessionId: string; result: CheckoutReturn } | null = null;
    if (paid) {
      const { state, receipt } = await returnFromCheckout(id, paid);
      checkout = { sessionId: paid, result: { state, receipt } };
    }
    return { trip: await getMyTrip(id), checkout };
  } catch (error) {
    if (error instanceof AccessDenied && error.status === 404) return null;
    throw error;
  }
}

/**
 * The guest's trip: what it is, where it stands, Pay (#pay), and their
 * messages with the KOS team (#messages; not while it's still in
 * checkout). Stripe sends the guest back here with ?paid={session id}: that payment is
 * recorded first (the webhook's path; a reload records nothing twice), then
 * the page shows the receipt. ?requested=1 follows a request to book. A trip
 * that isn't the guest's (or not yet: an unverified email) gets help, never
 * a hint it exists.
 */
export default async function MyTripRoute({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ paid?: string | string[]; requested?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const paid = typeof query.paid === "string" ? query.paid : null;
  // Signed out (a stale cookie): sign in, then back to this trip and its ?paid= return.
  const back = new URLSearchParams();
  if (paid) back.set("paid", paid);
  if (query.requested === "1") back.set("requested", "1");
  const session = await requireSessionFor(
    `/profile/trips/${encodeURIComponent(id)}${back.size > 0 ? `?${back.toString()}` : ""}`
  );
  const loaded = await load(id, paid);
  if (!loaded) {
    return <TripAccessHelp email={session.user.email} emailVerified={session.user.emailVerified} />;
  }
  // After load: opening the trip links the guest's verified email to it first.
  const messages = loaded.trip.inCheckout ? null : await getThread(loaded.trip.tripId, "guest");
  return (
    <MyTripPage
      trip={loaded.trip}
      messages={messages}
      viewer={{ email: session.user.email, emailVerified: session.user.emailVerified }}
      checkout={loaded.checkout}
      requested={query.requested === "1"}
      now={new Date()}
    />
  );
}
