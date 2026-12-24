import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { appSettings, ideas } from "@/database/schema";
import { ideaContentSchema, type BrandVoice, type IdeaContent } from "../studio.validation";
import { lastRunIds, toBrandVoice, visibleTo } from "./studio.reads";

/** Idea Studio's writes: only Marketing writes marketing.idea and app_setting.brand_voice. */

export async function insertIdeas(tx: Tx, rows: (typeof ideas.$inferInsert)[]): Promise<void> {
  await tx.insert(ideas).values(rows);
}

export interface LockedIdea {
  id: string;
  runId: string;
  position: number;
  topic: string;
  content: IdeaContent;
  savedAt: Date | null;
  campaignId: string | null;
  socialPostId: string | null;
}

/**
 * These ideas, locked so two presses go one after the other, by id. Without the ones that are gone,
 * or not this person's to see.
 */
export async function lockIdeas(
  tx: Tx,
  ids: readonly string[],
  userId: string
): Promise<LockedIdea[]> {
  const rows = await tx
    .select({
      id: ideas.id,
      runId: ideas.runId,
      position: ideas.position,
      topic: ideas.topic,
      content: ideas.content,
      savedAt: ideas.savedAt,
      campaignId: ideas.campaignId,
      socialPostId: ideas.socialPostId,
    })
    .from(ideas)
    .where(and(inArray(ideas.id, [...ids]), visibleTo(userId)))
    .orderBy(ideas.id)
    .for("update");
  return rows.flatMap((row) => {
    const kept = ideaContentSchema.safeParse(row.content);
    return kept.success ? { ...row, content: kept.data } : [];
  });
}

export async function updateIdea(
  tx: Tx,
  id: string,
  patch: Partial<typeof ideas.$inferInsert> & { updatedAt: Date }
): Promise<void> {
  await tx.update(ideas).set(patch).where(eq(ideas.id, id));
}

export async function removeIdea(tx: Tx, id: string): Promise<void> {
  await tx.delete(ideas).where(eq(ideas.id, id));
}

/** Forgets a person's older runs: every idea before their last five that wasn't saved or used. */
export async function pruneRuns(tx: Tx, userId: string): Promise<void> {
  const kept = await lastRunIds(tx, userId);
  if (kept.length === 0) return;
  await tx
    .delete(ideas)
    .where(
      and(
        eq(ideas.createdByUserId, userId),
        notInArray(ideas.runId, kept),
        isNull(ideas.savedAt),
        isNull(ideas.campaignId),
        isNull(ideas.socialPostId)
      )
    );
}

/** The brand voice, locked so two saves go one after the other. */
export async function lockBrandVoice(tx: Tx): Promise<BrandVoice> {
  const [row] = await tx
    .select({ voice: appSettings.brandVoice })
    .from(appSettings)
    .where(eq(appSettings.id, 1))
    .for("update");
  if (!row) throw new Error("The app_setting row is missing (migration 0086 inserts it)");
  return toBrandVoice(row.voice);
}

/** Null goes back to the voice in the code. updated_at stays, as in updateWelcomeSettings. */
export async function updateBrandVoice(tx: Tx, voice: BrandVoice | null): Promise<void> {
  await tx.update(appSettings).set({ brandVoice: voice }).where(eq(appSettings.id, 1));
}
