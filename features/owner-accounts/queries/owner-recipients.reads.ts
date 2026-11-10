import { and, asc, eq, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { ownerAccountMembers, ownerAccounts, users } from "@/database/schema";
import { pickOwnerRecipients, type OwnerRecipients } from "../domain/ask-recipients";

/**
 * Who an owner's asks and notices go to (pickOwnerRecipients). KOS fleet has
 * no one: nobody asks KOS. An account that isn't there has no one either.
 * Deactivated members are left out.
 */
export async function ownerRecipients(q: Queryable, ownerAccountId: string): Promise<OwnerRecipients> {
  const [account] = await q
    .select({
      isHouse: ownerAccounts.isHouse,
      contactEmail: ownerAccounts.contactEmail,
      contactPhone: ownerAccounts.contactPhone,
      smsConsentAt: ownerAccounts.smsConsentAt,
      smsOptedOutAt: ownerAccounts.smsOptedOutAt,
    })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, ownerAccountId));
  if (!account || account.isHouse) {
    return { emails: [], textTo: null, textSeesPay: false, callPhone: null };
  }
  const members = await q
    .select({
      email: users.email,
      firstName: users.firstName,
      fullName: users.name,
      role: ownerAccountMembers.role,
    })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    // A deactivated member gets no asks: the link answers without a login.
    .where(and(eq(ownerAccountMembers.ownerAccountId, ownerAccountId), sql`${users.banned} IS NOT TRUE`))
    .orderBy(asc(users.email));
  return pickOwnerRecipients(members, account);
}
