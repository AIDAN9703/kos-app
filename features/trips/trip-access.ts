import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { normalizeEmail } from "@/shared/domain/contact";
import { systemActor } from "@/shared/lib/auth/actor";
import type { statement } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { getTripAccess } from "./queries/trips.reads";
import { portalCan, tripsBaseFor, type StaffPortal } from "./staff-portal";

/**
 * Who is looking at a trip and what the page shows them, in the portal it's
 * in: the broker portal shows what a broker sees, whoever opens it.
 */
export interface TripViewer {
  userId: string;
  basePath: "/admin/trips" | "/brokers/trips";
  canAssign: boolean;
  canSeeEconomics: boolean;
  canRecordPayments: boolean;
  /** Take back a payment recorded by mistake (payment:correct). */
  canCorrectPayments: boolean;
  /** Refunds and their review: a super admin's (payment:refund). */
  canRefund: boolean;
  canCancelPaid: boolean;
  canPayLater: boolean;
  canSetOwnerPay: boolean;
  /** Null when the viewer may discount over the limit. */
  maxDiscountBps: number | null;
}

type TripAction = (typeof statement.trip)[number];

/** What a broker may do on a trip nobody has taken yet (section 9). */
const UNASSIGNED_ACTIONS: readonly TripAction[] = ["view", "claim"];

/**
 * The signed-in staff member may do this to the trip: admins on any; a broker
 * on their own, and on unassigned ones to view and claim (section 9).
 *
 * A trip that doesn't exist, or a hidden Instant Book trip still in checkout,
 * is "not found" (404); so is a broker's view of someone else's trip, which
 * they can't know exists.
 *
 * `portal` is the portal the page is in (the trip page's route): the
 * viewer's links and what the page shows follow it (portalCan). Access
 * itself is always the user's own.
 */
export async function assertTripAccess(
  tripId: string,
  action: TripAction,
  portal: StaffPortal = "admin"
): Promise<{ user: SessionUser; viewer: TripViewer }> {
  const user = await assertCan({ trip: [action] });
  if (!user.isAdmin && !user.isBroker) throw new AccessDenied();
  const trip = await getTripAccess(db, tripId);
  if (!trip || trip.hiddenUntilPaid) throw new AccessDenied("That trip doesn't exist.", 404);
  if (!can(user, { trip: ["view-all"] }) && trip.staffUserId !== user.id) {
    if (trip.staffUserId !== null) throw new AccessDenied("That trip doesn't exist.", 404);
    if (!UNASSIGNED_ACTIONS.includes(action)) {
      throw new AccessDenied("Claim this trip first.", 403);
    }
  }
  const lens = (request: Parameters<typeof portalCan>[2]) => portalCan(user, portal, request);
  const overLimit = lens({ trip: ["discount-over-limit"] });
  return {
    user,
    viewer: {
      userId: user.id,
      basePath: tripsBaseFor(user, portal),
      canAssign: lens({ trip: ["assign"] }),
      canSeeEconomics: lens({ trip: ["view-economics"] }),
      canRecordPayments: lens({ payment: ["record-manual"] }),
      canCorrectPayments: lens({ payment: ["correct"] }),
      canRefund: lens({ payment: ["refund"] }),
      canCancelPaid: lens({ trip: ["cancel-paid"] }),
      canPayLater: lens({ trip: ["pay-later"] }),
      canSetOwnerPay: lens({ trip: ["owner-pay"] }),
      maxDiscountBps: overLimit ? null : (await getPolicy(db)).brokerMaxDiscountBps,
    },
  };
}

/**
 * The signed-in guest's trip: customer.user_id is them, or the customer has no
 * user and the same verified email (then they're linked on the spot).
 *
 * A hidden Instant Book trip passes for its own guest: they come back from
 * checkout before Stripe's news has made it visible. Anyone else gets "not
 * found" (404), so trip ids can't be probed.
 */
export async function assertMyTrip(
  tripId: string
): Promise<{ user: SessionUser; tripId: string; customerId: string }> {
  const user = await assertSignedIn("Sign in to see your trip.");
  const trip = await getTripAccess(db, tripId);
  const notFound = () => new AccessDenied("That trip doesn't exist.", 404);
  if (!trip) throw notFound();
  if (trip.customerUserId === user.id)
    return { user, tripId: trip.id, customerId: trip.customerId };
  const sameEmail =
    trip.customerUserId === null &&
    user.emailVerified &&
    trip.customerEmail !== null &&
    trip.customerEmail === normalizeEmail(user.email);
  if (!sameEmail) throw notFound();
  const linked = await runUseCase(
    linkCustomerToUser,
    { userId: user.id },
    systemActor("guest opened their trip")
  );
  if (linked.customerId !== trip.customerId) throw notFound();
  return { user, tripId: trip.id, customerId: trip.customerId };
}
