import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { socialPosts } from "@/database/schema";

/** Social post writes: only Marketing writes marketing.social_post. */

export async function insertSocialPost(
  tx: Tx,
  row: typeof socialPosts.$inferInsert
): Promise<string> {
  const [created] = await tx.insert(socialPosts).values(row).returning({ id: socialPosts.id });
  return created.id;
}

/** False when there's no such post (any more). */
export async function updateSocialPost(
  tx: Tx,
  id: string,
  patch: Partial<typeof socialPosts.$inferInsert> & { updatedAt: Date }
): Promise<boolean> {
  const rows = await tx
    .update(socialPosts)
    .set(patch)
    .where(eq(socialPosts.id, id))
    .returning({ id: socialPosts.id });
  return rows.length > 0;
}

/** False when it was gone already. */
export async function removeSocialPost(tx: Tx, id: string): Promise<boolean> {
  const rows = await tx
    .delete(socialPosts)
    .where(eq(socialPosts.id, id))
    .returning({ id: socialPosts.id });
  return rows.length > 0;
}
