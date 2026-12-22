import "server-only";

import { db } from "@/database/client";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { normalizeEmail } from "@/shared/domain/contact";
import { systemActor } from "@/shared/lib/auth/actor";
import type { statement } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { isStaffDraft } from "./domain/stages";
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
  /** The team's changes (trip:edit): any stage, no-show, reopen, cancel. */
  canEdit: boolean;
  /** The owner's yes, Ask again, captain and crew (trip:confirm). */
  canConfirm: boolean;
  canMarkLost: boolean;
  /** A discount, or a price under the rate card (trip:discount). */
  canDiscount: boolean;
  canSeeEconomics: boolean;
  canRecordPayments: boolean;
  /** Take back a payment recorded by mistake (payment:correct). */
  canCorrectPayments: boolean;
  /** Refunds and their review: a super admin's (payment:refund). */
  canRefund: boolean;
  canCancelPaid: boolean;
  canPayLater: boolean;
  canSetOwnerPay: boolean;
}

type TripAction = (typeof statement.trip)[number];

/**
 * The signed-in staff member may do this to the trip: staff in the admin
 * portal (portal:admin) on any they may see (trip:view-all), a broker only on
 * their own (section 9). An action their roles don't hold is the team's, and
 * said so.
 *
 * A trip that doesn't exist, or a hidden Instant Book trip still in checkout,
 * is "not found" (404); so is any trip that isn't a broker's own (someone
 * else's, or nobody's yet), which they can't know exists.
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
  const user = await assertCan({ trip: ["view"] });
  if (!user.isStaff && !user.isBroker) throw new AccessDenied();
  if (!can(user, { trip: [action] })) {
    // Staff are the KOS team: "the KOS team" is for a broker.
    throw user.isStaff ? new AccessDenied() : new AccessDenied("Only the KOS team can do that.");
  }
  const trip = await getTripAccess(db, tripId);
  const mayOpen = can(user, { trip: ["view-all"] }) || trip?.staffUserId === user.id;
  if (!trip || trip.hiddenUntilPaid || !mayOpen) {
    throw new AccessDenied("That trip doesn't exist.", 404);
  }
  const lens = (request: Parameters<typeof portalCan>[2]) => portalCan(user, portal, request);
  return {
    user,
    viewer: {
      userId: user.id,
      basePath: tripsBaseFor(user, portal),
      canAssign: lens({ trip: ["assign"] }),
      canEdit: lens({ trip: ["edit"] }),
      canConfirm: lens({ trip: ["confirm"] }),
      canMarkLost: lens({ trip: ["mark-lost"] }),
      canDiscount: lens({ trip: ["discount"] }),
      canSeeEconomics: lens({ trip: ["view-economics"] }),
      canRecordPayments: lens({ payment: ["record-manual"] }),
      canCorrectPayments: lens({ payment: ["correct"] }),
      canRefund: lens({ payment: ["refund"] }),
      canCancelPaid: lens({ trip: ["cancel-paid"] }),
      canPayLater: lens({ trip: ["pay-later"] }),
      canSetOwnerPay: lens({ trip: ["owner-pay"] }),
    },
  };
}

/**
 * The signed-in guest's trip: customer.user_id is them, or the customer has no
 * user and the same verified email (then they're linked on the spot).
 *
 * A hidden Instant Book trip passes for its own guest: they come back from
 * checkout before Stripe's news has made it visible. A draft the team hasn't
 * sent is "not found" even for its guest. So is anyone else's trip (404), so
 * trip ids can't be probed.
 */
export async function assertMyTrip(
  tripId: string
): Promise<{ user: SessionUser; tripId: string; customerId: string }> {
  const user = await assertSignedIn("Sign in to see your trip.");
  const trip = await getTripAccess(db, tripId);
  const notFound = () => new AccessDenied("That trip doesn't exist.", 404);
  if (!trip || isStaffDraft(trip)) throw notFound();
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
