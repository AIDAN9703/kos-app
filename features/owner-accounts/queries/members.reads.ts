import { asc, eq, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { ownerAccountMembers, ownerAccounts } from "@/database/schema";
import type { OwnerMembership } from "../owner-accounts.types";

/**
 * Who belongs to which owner account. Not access-checked: the owner access
 * module (owner-access.ts) decides who may see what.
 */

/**
 * The owners a person belongs to: owner roles first, then A to Z. The house
 * account (KOS Yachts) is flagged: it has no owner portal.
 */
export async function membershipsForUser(q: Queryable, userId: string): Promise<OwnerMembership[]> {
  return q
    .select({
      accountId: ownerAccounts.id,
      accountName: ownerAccounts.name,
      role: ownerAccountMembers.role,
      isHouse: ownerAccounts.isHouse,
    })
    .from(ownerAccountMembers)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, ownerAccountMembers.ownerAccountId))
    .where(eq(ownerAccountMembers.userId, userId))
    .orderBy(asc(ownerAccountMembers.role), asc(sql`lower(${ownerAccounts.name})`));
}
