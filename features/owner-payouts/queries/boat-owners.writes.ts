import { inArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { boats } from "@/database/schema";
import type { OwnerApproval } from "@/shared/domain/values";

/**
 * boat.owner_account_id, for moving boats to another owner (rule 11.8).
 *
 * The table map gives this column to owner-accounts, whose query files are
 * rebuilt in wave 3 (W3-4). W2-5 owns the move use cases but no
 * owner-accounts query file, so the one write lives here, next to the payout
 * queries the move changes. It can move to features/owner-accounts/queries
 * with no change to its callers' behaviour.
 */
export async function setBoatsOwner(
  tx: Tx,
  boatIds: string[],
  toOwnerAccountId: string
): Promise<void> {
  if (boatIds.length === 0) return;
  await tx
    .update(boats)
    .set({ ownerAccountId: toOwnerAccountId, updatedAt: sql`now()` })
    .where(inArray(boats.id, boatIds));
}

/**
 * boat.owner_approval for boats moved to another owner (PORTALS 7.1): KOS
 * fleet always pre-approved, any other owner as staff chose. The table's
 * check refuses Ask on an Instant Book boat; the move checks it first.
 */
export async function setBoatsApproval(
  tx: Tx,
  boatIds: string[],
  ownerApproval: OwnerApproval
): Promise<void> {
  if (boatIds.length === 0) return;
  await tx
    .update(boats)
    .set({ ownerApproval, updatedAt: sql`now()` })
    .where(inArray(boats.id, boatIds));
}
