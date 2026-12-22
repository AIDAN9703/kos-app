import "server-only";

import { db } from "@/database/client";
import { openableTrips } from "@/features/trips/domain/staff-scope";
import { tripStaffOf } from "@/features/trips/queries/trip-staff.reads";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import type { InquiryRow, StaffScope } from "./inquiry.types";
import { getInquiry } from "./queries/inquiries.reads";

/** Which inquiries this staff member sees in lists: all with inquiry:view-all, else their own. */
export function inquiryScope(user: SessionUser): StaffScope {
  return { userId: user.id, viewAll: can(user, { inquiry: ["view-all"] }) };
}

/**
 * The signed-in staff member may act on this inquiry (section 9). The
 * statement first (inquiry:<action>; one their roles don't hold is refused:
 * plainly for staff, as the team's for a broker), then the row: an admin (inquiry:view-all) may act on
 * any, a broker only on their own. Any other lead, unassigned ones included,
 * is "not found" to a broker, so its existence doesn't leak.
 *
 * The trip a broker's lead became can be someone else's (the guest moved to
 * another broker or to KOS before it was built, or the trip was moved
 * since). The trip's own rule decides (openableTrips): one they can't open
 * isn't named, so `convertedTripId` is null for them.
 */
export async function assertInquiryAccess(
  inquiryId: string,
  action: "view" | "edit" | "claim" | "assign"
): Promise<{ user: SessionUser; inquiry: InquiryRow }> {
  const user = await assertCan({ inquiry: ["view"] });
  if (!can(user, { inquiry: [action] })) {
    // Staff are the KOS team (Finance only reads leads): "the KOS team" is for a broker.
    throw user.isStaff ? new AccessDenied() : new AccessDenied("Only the KOS team can do that.");
  }
  const inquiry = await getInquiry(db, inquiryId);
  const viewAll = inquiryScope(user).viewAll;
  if (!inquiry || (!viewAll && inquiry.staffUserId !== user.id)) {
    throw new AccessDenied("That lead doesn't exist.", 404);
  }
  const tripId = inquiry.convertedTripId;
  if (viewAll || tripId === null) return { user, inquiry };
  const opens = openableTrips([tripId], await tripStaffOf(db, [tripId]), {
    userId: user.id,
    viewAll: false,
  });
  return { user, inquiry: opens.has(tripId) ? inquiry : { ...inquiry, convertedTripId: null } };
}
