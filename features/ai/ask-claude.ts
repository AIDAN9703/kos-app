import "server-only";

import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { generateText, NoObjectGeneratedError, Output, type LanguageModelUsage } from "ai";
import type { z } from "zod";
import type { AiOutcome } from "@/shared/domain/values";
import { CLAUDE_MODEL } from "@/shared/lib/ai/model";
import { endedShort, providerFailure } from "./provider-failure";

export type AiFailure = Exclude<AiOutcome, "STARTED" | "OK">;
export type AiAnswer<T> = { ok: true; value: T } | { ok: false; outcome: AiFailure };

interface AiUse {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

interface Question<T> {
  /** The part that never changes: Claude keeps it between calls. */
  instructions: string;
  prompt: string;
  schema: z.ZodType<T>;
  maxOutputTokens: number;
}

const TRY_MS = 100_000;

/**
 * One question to Claude, answered in the shape of `schema`. An answer that can't be used is asked
 * for once more; nothing else is. Never throws for a failure on Claude's side, and logs no more
 * than its kind and status code.
 */
export async function askClaude<T>({
  onUse,
  ...question
}: Question<T> & {
  /** Called once, with both tries together. */
  onUse: (use: AiUse) => void;
}): Promise<AiAnswer<T>> {
  const use: AiUse = { model: CLAUDE_MODEL, inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
  let answer = await tryOnce(question, use);
  if (!answer.ok && answer.outcome === "UNUSABLE") answer = await tryOnce(question, use);
  onUse(use);
  return answer;
}

async function tryOnce<T>(question: Question<T>, use: AiUse): Promise<AiAnswer<T>> {
  try {
    const result = await generateText({
      model: anthropic(CLAUDE_MODEL),
      instructions: {
        role: "system",
        content: question.instructions,
        providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
      },
      prompt: question.prompt,
      output: Output.object({ schema: question.schema }),
      maxOutputTokens: question.maxOutputTokens,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(TRY_MS),
      providerOptions: {
        anthropic: {
          effort: "medium",
          // A request its safety check stops is tried on another model before it comes back refused.
          fallbacks: "default",
        } satisfies AnthropicLanguageModelOptions,
      },
    });
    addUse(use, result.usage, result.response.modelId);
    // Before the answer itself: one that was stopped may still read as whole.
    const stopped = endedShort(result.finishReason);
    // An answer that is all thinking has no output to read.
    if (stopped || result.text.trim() === "") return failed(stopped ?? "UNUSABLE", null);
    return { ok: true, value: result.output };
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error)) {
      if (error.usage) addUse(use, error.usage, error.response?.modelId);
      return failed(endedShort(error.finishReason) ?? "UNUSABLE", null);
    }
    const { outcome, status } = providerFailure(error);
    return failed(outcome, status);
  }
}

function failed(outcome: AiFailure, status: number | null): { ok: false; outcome: AiFailure } {
  console.error("[ai] no answer:", outcome, status ?? "no status");
  return { ok: false, outcome };
}

function addUse(use: AiUse, spent: LanguageModelUsage, model: string | undefined): void {
  use.model = model ?? use.model;
  use.inputTokens += spent.inputTokens ?? 0;
  use.outputTokens += spent.outputTokens ?? 0;
  use.cachedTokens += spent.inputTokenDetails.cacheReadTokens ?? 0;
}
