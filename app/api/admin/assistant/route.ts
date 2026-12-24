import { after } from "next/server";
import { anthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  type LanguageModelUsage,
} from "ai";
import { READ_MARKETING, USE_ASSISTANT } from "@/features/admin/assistant/assistant-access";
import { readConversation } from "@/features/admin/assistant/chat-request";
import type { AgentMessage } from "@/features/admin/assistant/conversation";
import { agentInstructions, contextMessage } from "@/features/admin/assistant/instructions";
import { assistantToolsFor } from "@/features/admin/assistant/tools";
import { startAiUse } from "@/features/ai/ai-use.data";
import type { AiFailure } from "@/features/ai/ask-claude";
import { aiFailureWords } from "@/features/ai/domain/ai-words";
import { endedShort, providerFailure } from "@/features/ai/provider-failure";
import { pickableRegions } from "@/features/settings/domain/regions";
import { getRegionChoices } from "@/features/settings/regions.data";
import { aiReady, CLAUDE_MODEL } from "@/shared/lib/ai/model";
import { UserFacingError } from "@/shared/lib/errors";
import { assertCan, can, type SessionUser } from "@/shared/lib/utils/auth-utils";
import { checkRateLimit } from "@/shared/lib/utils/rate-limit";

export const maxDuration = 120;

/** Short of maxDuration, so an answer that takes too long still says so and is written down. */
const ANSWER_MS = 100_000;
const MAX_STEPS = 6;
/** For a step's thinking and words together. Always set: the default holds credit for the model's most. */
const STEP_MAX_TOKENS = 8_000;

const words = (outcome: AiFailure | "LIMIT" | "NOT_SET_UP") => aiFailureWords(outcome, "KOS Agent");
const plain = (text: string, status: number) => new Response(text, { status });

/**
 * The KOS Agent: streams Claude's answer, which reads the admin's own read-only doors as tools
 * (each checks access again). For staff who see every trip and the company's economics
 * (USE_ASSISTANT). It writes nothing but the use log.
 */
export async function POST(request: Request) {
  let me: SessionUser;
  try {
    me = await assertCan(USE_ASSISTANT);
  } catch (error) {
    if (error instanceof UserFacingError) return plain(error.message, error.status);
    throw error;
  }
  if (!aiReady()) return plain(words("NOT_SET_UP"), 503);
  if (!checkRateLimit(`kos-agent:${me.id}`, { limit: 5, windowMs: 60_000 }).allowed) {
    return plain("Too many messages. Wait a minute, then try again.", 429);
  }

  const conversation = readConversation(await request.text());
  if (!conversation.ok) return plain(conversation.words, conversation.status);

  const readsMarketing = can(me, READ_MARKETING);
  const tools = assistantToolsFor(readsMarketing);
  const context = contextMessage({
    now: new Date(),
    firstName: me.name?.split(/\s+/)[0] || "a member of the team",
    regions: pickableRegions(await getRegionChoices()).map((r) => r.name),
  });
  const messages = await convertToModelMessages(conversation.messages);

  const use = await startAiUse({ feature: "AGENT", userId: me.id });
  if (!use) return plain(words("LIMIT"), 429);

  const steps: { usage: LanguageModelUsage; response: { modelId: string } }[] = [];
  const total = (of: (usage: LanguageModelUsage) => number | undefined) =>
    steps.reduce((sum, step) => sum + (of(step.usage) ?? 0), 0);
  const finish = (outcome: AiFailure | "OK") =>
    use.finish({
      outcome,
      model: steps.at(-1)?.response.modelId,
      inputTokens: total((u) => u.inputTokens),
      outputTokens: total((u) => u.outputTokens),
      cachedTokens: total((u) => u.inputTokenDetails.cacheReadTokens),
    });

  const tooLong = AbortSignal.timeout(ANSWER_MS);
  const result = streamText({
    model: anthropic(CLAUDE_MODEL),
    // The tools and these words are kept by Claude between questions, whoever asks.
    instructions: {
      role: "system",
      content: agentInstructions(readsMarketing),
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    },
    messages: [{ role: "user", content: context }, ...messages],
    tools,
    stopWhen: isStepCount(MAX_STEPS),
    maxOutputTokens: STEP_MAX_TOKENS,
    abortSignal: AbortSignal.any([request.signal, tooLong]),
    providerOptions: {
      anthropic: {
        effort: "medium",
        // The conversation so far, for the next question.
        cacheControl: { type: "ephemeral" },
        // A request its safety check stops is tried on another model before it comes back refused.
        fallbacks: "default",
      } satisfies AnthropicLanguageModelOptions,
    },
    onStepEnd: (step) => void steps.push(step),
    onEnd: ({ finishReason }) => finish(endedShort(finishReason) ?? "OK"),
    // Stopped by the person asking, or by the clock.
    onAbort: () => finish(tooLong.aborted ? "TIMED_OUT" : "OK"),
    onError: ({ error }) => {
      const { outcome, status } = providerFailure(error);
      console.error("[kos-agent] no answer:", outcome, status ?? "no status");
      return finish(outcome);
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream<typeof tools, AgentMessage>({
      stream: result.stream,
      // Thinking never leaves the server, so none can come back out of its place.
      sendReasoning: false,
      onError: (error) => words(providerFailure(error).outcome),
      messageMetadata: ({ part }) => {
        const early =
          part.type === "abort"
            ? "TIMED_OUT"
            : part.type === "finish"
              ? endedShort(part.finishReason)
              : null;
        return early ? { endedShort: early } : undefined;
      },
    }),
    // Read to its end even when the reader has left, so the use log is always finished.
    consumeSseStream: ({ stream }) => after(consumeStream({ stream })),
  });
}
