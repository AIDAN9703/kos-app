import type { AiFeature, AiOutcome } from "@/shared/domain/values";
import { CLAUDE_MODEL } from "@/shared/lib/ai/model";
import type { UseCase } from "@/shared/lib/use-case";
import { atDailyLimit, limitsSince } from "../domain/ai-limits";
import { countAiUses } from "../queries/ai-use.reads";
import * as writes from "../queries/ai-use.writes";

export interface AiUseResult {
  outcome: Exclude<AiOutcome, "STARTED">;
  /** The model that answered, when it wasn't the usual one. */
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cachedTokens?: number;
}

/** Takes one of today's uses. Null when the person or the company has none left. */
export const startAiUse: UseCase<
  { feature: AiFeature; userId: string },
  { useId: string } | null
> = async (ctx, { feature, userId }) => {
  await writes.lockAiUses(ctx.tx, feature);
  const used = await countAiUses(ctx.tx, { feature, userId, since: limitsSince(ctx.now) });
  if (atDailyLimit(feature, used)) return null;
  const useId = await writes.insertAiUse(ctx.tx, {
    feature,
    userId,
    model: CLAUDE_MODEL,
    createdAt: ctx.now,
  });
  return { useId };
};

export const finishAiUse: UseCase<{ useId: string; result: AiUseResult }, void> = (
  ctx,
  { useId, result }
) => writes.closeAiUse(ctx.tx, useId, { ...result, finishedAt: ctx.now });
