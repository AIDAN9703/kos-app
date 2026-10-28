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
 * account (KOS fleet) is flagged: it has no owner portal.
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

/**
 * One owner account as the portal shows it to its Owner, for an admin's
 * read-only "Open as owner" (PORTALS 9.7). Null when there's no such account.
 */
export async function ownerAccountAsOwner(q: Queryable, accountId: string): Promise<OwnerMembership | null> {
  const [row] = await q
    .select({ accountId: ownerAccounts.id, accountName: ownerAccounts.name, isHouse: ownerAccounts.isHouse })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, accountId))
    .limit(1);
  return row ? { ...row, role: "OWNER" } : null;
}
