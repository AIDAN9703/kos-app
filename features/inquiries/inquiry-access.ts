import "server-only";

import { db } from "@/database/client";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import type { InquiryRow, StaffScope } from "./inquiry.types";
import { getInquiry } from "./queries/inquiries.reads";

/** Which inquiries this staff member sees in lists: all with inquiry:view-all, else their own and the unassigned. */
export function inquiryScope(user: SessionUser): StaffScope {
  return { userId: user.id, viewAll: can(user, { inquiry: ["view-all"] }) };
}

/**
 * The signed-in staff member may act on this inquiry (section 9). The
 * statement first (inquiry:<action>), then the row:
 * - an admin (inquiry:view-all) may act on any;
 * - a broker sees and claims their own and the unassigned ones, and edits only
 *   their own ("claim it first");
 * - someone else's inquiry is "not found" to a broker, so its existence doesn't leak.
 */
export async function assertInquiryAccess(
  inquiryId: string,
  action: "view" | "edit" | "claim" | "assign"
): Promise<{ user: SessionUser; inquiry: InquiryRow }> {
  const user = await assertCan({ inquiry: [action] });
  const inquiry = await getInquiry(db, inquiryId);
  const notFound = new AccessDenied("That inquiry doesn't exist.", 404);
  if (!inquiry) throw notFound;
  if (inquiryScope(user).viewAll) return { user, inquiry };

  const mine = inquiry.staffUserId === user.id;
  const unassigned = inquiry.staffUserId === null;
  if (!mine && !unassigned) throw notFound;
  if (action === "edit" && !mine) {
    throw new AccessDenied("Claim this inquiry first.", 403);
  }
  return { user, inquiry };
}
