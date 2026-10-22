import { db } from "@/database/client";
import { sendMessage } from "@/features/messaging/send";
import { getPaymentTripContext } from "@/features/payments/queries/payments.reads";
import { isRelayAddress } from "@/shared/domain/contact";
import { getBaseUrl } from "@/shared/lib/utils/base-url";

/**
 * guest.account_invite when the trip's customer has no account (rule 2.2):
 * "see your trip: sign in with your email". Once per customer. Never throws.
 */
export async function maybeInviteGuestFlow(i: { tripId: string }): Promise<void> {
  try {
    const context = await getPaymentTripContext(db, i.tripId);
    const customer = context?.customer;
    if (!context || !customer || customer.userId || !customer.email) return;
    if (isRelayAddress(customer.email)) return;
    const callback = encodeURIComponent(`/profile/trips/${context.tripId}`);
    await sendMessage({
      dedupeKey: `account_invite:${customer.id}`,
      channel: "EMAIL",
      template: "guest.account_invite",
      data: {
        name: customer.name,
        email: customer.email,
        signInUrl: `${getBaseUrl()}/sign-in?callbackUrl=${callback}`,
        tripRef: context.tripRef,
      },
      to: { address: customer.email, name: customer.name },
      audience: "guest",
      links: { customerId: customer.id, tripId: context.tripId },
    });
  } catch (error) {
    console.error(`[Payments] Account invite for trip ${i.tripId} failed:`, error);
  }
}
