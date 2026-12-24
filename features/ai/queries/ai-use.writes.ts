import { and, eq, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { aiUses } from "@/database/schema";
import type { AiFeature } from "@/shared/domain/values";

/** Only features/ai writes ai_use. */

/** One start at a time for a feature, so two at once can't both take the last one of the day. */
export async function lockAiUses(tx: Tx, feature: AiFeature): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`ai_use:${feature}`}))`);
}

export async function insertAiUse(tx: Tx, row: typeof aiUses.$inferInsert): Promise<string> {
  const [made] = await tx.insert(aiUses).values(row).returning({ id: aiUses.id });
  return made.id;
}

/** Only while it's open: the first ending said is the one that stays. */
export async function closeAiUse(
  tx: Tx,
  id: string,
  patch: Partial<typeof aiUses.$inferInsert> & { finishedAt: Date }
): Promise<void> {
  await tx
    .update(aiUses)
    .set(patch)
    .where(and(eq(aiUses.id, id), eq(aiUses.outcome, "STARTED")));
}
