import { and, count, eq, gt, gte, notInArray, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { aiUses } from "@/database/schema";
import type { AiFeature } from "@/shared/domain/values";
import { UNCOUNTED_OUTCOMES } from "../domain/ai-limits";

/** How often this person, and everyone together, used a feature since then. */
export async function countAiUses(
  q: Queryable,
  { feature, userId, since }: { feature: AiFeature; userId: string; since: Date }
): Promise<{ person: number; company: number }> {
  const [row] = await q
    .select({
      person: sql<number>`count(*) filter (where ${aiUses.userId} = ${userId})`.mapWith(Number),
      company: count(),
    })
    .from(aiUses)
    .where(
      and(
        eq(aiUses.feature, feature),
        gte(aiUses.createdAt, since),
        // Claude can turn busy partway, after steps that are paid for.
        or(notInArray(aiUses.outcome, [...UNCOUNTED_OUTCOMES]), gt(aiUses.inputTokens, 0))
      )
    );
  return row;
}
