import "server-only";

import { db } from "@/database/client";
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
 * statement first (inquiry:<action>; one their roles don't hold is the
 * team's, and said so), then the row: an admin (inquiry:view-all) may act on
 * any, a broker only on their own. Any other lead, unassigned ones included,
 * is "not found" to a broker, so its existence doesn't leak.
 */
export async function assertInquiryAccess(
  inquiryId: string,
  action: "view" | "edit" | "claim" | "assign"
): Promise<{ user: SessionUser; inquiry: InquiryRow }> {
  const user = await assertCan({ inquiry: ["view"] });
  if (!can(user, { inquiry: [action] })) throw new AccessDenied("Only the KOS team can do that.");
  const inquiry = await getInquiry(db, inquiryId);
  if (!inquiry || (!inquiryScope(user).viewAll && inquiry.staffUserId !== user.id)) {
    throw new AccessDenied("That lead doesn't exist.", 404);
  }
  return { user, inquiry };
}
