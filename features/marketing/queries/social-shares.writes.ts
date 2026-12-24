import { and, eq, ne } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { socialPosts, socialShares } from "@/database/schema";
import type { SharedPost } from "../social-shares.types";

/** Share writes: only Marketing writes marketing.social_post_share. */

/**
 * The post, held to the end of the transaction. Everything that changes a post's shares holds the
 * post first, so two people sending it take turns. Null when it's gone.
 */
export async function lockPost(tx: Tx, id: string): Promise<SharedPost | null> {
  const [row] = await tx
    .select({
      day: socialPosts.day,
      minutes: socialPosts.minutes,
      channels: socialPosts.channels,
      format: socialPosts.format,
      caption: socialPosts.caption,
      imageUrl: socialPosts.imageUrl,
      publishedAt: socialPosts.publishedAt,
    })
    .from(socialPosts)
    .where(eq(socialPosts.id, id))
    .for("update");
  return row ?? null;
}

type NewShare = typeof socialShares.$inferInsert;

/** Returns the new share's id. */
export async function insertShare(tx: Tx, row: NewShare): Promise<string> {
  const [created] = await tx.insert(socialShares).values(row).returning({ id: socialShares.id });
  return created.id;
}

export async function updateShare(tx: Tx, id: string, patch: Partial<NewShare>): Promise<void> {
  await tx.update(socialShares).set(patch).where(eq(socialShares.id, id));
}

/** Takes a post in Buffer off the share that had it by mistake, which then isn't in Buffer. */
export async function freeBufferPost(
  tx: Tx,
  bufferPostId: string,
  ownerId: string,
  error: string,
  now: Date
): Promise<void> {
  await tx
    .update(socialShares)
    .set({ status: "FAILED", bufferPostId: null, error, updatedAt: now })
    .where(and(eq(socialShares.bufferPostId, bufferPostId), ne(socialShares.id, ownerId)));
}
