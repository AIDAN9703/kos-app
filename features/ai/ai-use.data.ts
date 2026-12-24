import "server-only";

import type { AiFeature } from "@/shared/domain/values";
import { systemActor } from "@/shared/lib/auth/actor";
import { runUseCase } from "@/shared/lib/use-case";
import * as useCases from "./use-cases";

const ACTOR = systemActor("ai-use");

/**
 * The AI's use log, and the daily limits it's counted for. The caller has already checked who is
 * asking. Null when the person or the company is at the limit.
 */
export async function startAiUse(input: { feature: AiFeature; userId: string }): Promise<{
  /** Writes down how it ended. A failure here is logged and never costs the person their answer. */
  finish(result: useCases.AiUseResult): Promise<void>;
} | null> {
  const started = await runUseCase(useCases.startAiUse, input, ACTOR);
  if (!started) return null;
  return {
    async finish(result) {
      try {
        await runUseCase(useCases.finishAiUse, { useId: started.useId, result }, ACTOR);
      } catch (error) {
        // What is left at STARTED counts as used.
        console.error("[ai-use]", error);
      }
    },
  };
}
