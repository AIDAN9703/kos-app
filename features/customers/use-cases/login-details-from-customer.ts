import { logEvent } from "@/features/history/log";
import { isStandInName, normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { displayName } from "@/shared/lib/auth/session-user";
import type { Ctx } from "@/shared/lib/use-case";
import type { CustomerRow } from "../customer.types";
import type { UserContact } from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";

/**
 * A guest the team already knows signs in: a login made by an emailed code
 * starts with no name and no phone number, though the team typed both on
 * their record. The login takes them from the record it is linked to, which
 * only a proven email links (rule 2.2), so the guest isn't asked for what KOS
 * already has (missingDetails). Each fills a blank and never overwrites: a
 * name only while the login has none at all, and never a stand-in (the start
 * of their email). The phone arrives unproven, so text sign-in still needs
 * its own code. Part of linkCustomerToUser, which every sign-in runs.
 */
export async function loginDetailsFromCustomer(
  ctx: Ctx,
  user: UserContact,
  customer: CustomerRow
): Promise<void> {
  const [first, ...rest] = customer.name.trim().split(/\s+/);
  const named = !user.firstName?.trim() && !user.lastName?.trim();
  const name =
    named && first && !isStandInName(customer.name, user.email)
      ? { firstName: first, lastName: rest.join(" ") || null }
      : null;
  const phone = user.phoneNumber?.trim() ? null : normalizePhone(customer.phone);
  if (!name && !phone) return;

  await customerWrites.fillLoginDetails(ctx.tx, user.id, {
    ...(name ? { ...name, name: displayName(name.firstName, name.lastName, user.email) } : {}),
    ...(phone ? { phoneNumber: phone, phoneVerified: false } : {}),
  });
  await logEvent(ctx, {
    customerId: customer.id,
    subjectUserId: user.id,
    type: EVENT_TYPES.LOGIN_DETAILS_CHANGED,
    summary: `Their login took its ${[name ? "name" : null, phone ? "phone" : null]
      .filter(Boolean)
      .join(" and ")} from this guest record`,
    after: { ...(name ? { name: customer.name.trim() } : {}), ...(phone ? { phone } : {}) },
  });
}
