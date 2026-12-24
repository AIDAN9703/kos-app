import type { UIMessage } from "ai";
import type { AiFailure } from "@/features/ai/ask-claude";

/** How much of a conversation goes with a question. The route refuses more than this. */

export const QUESTION_MAX = 2000;
export const MESSAGES_MAX = 30;
export const CONVERSATION_MAX_BYTES = 200_000;

/** An answer says beside itself why it ended early, if it did. */
export type AgentMessage = UIMessage<{ endedShort: AiFailure }>;

export const conversationBody = (messages: readonly unknown[]): string =>
  JSON.stringify({ messages });

export const bytesIn = (text: string): number => new TextEncoder().encode(text).length;

/**
 * The newest part of a conversation that fits. Older turns go whole, a question with its answer,
 * so an answer never arrives without what it answered.
 */
export function recentTurns<M extends Pick<UIMessage, "role" | "parts">>(messages: M[]): M[] {
  // An answer stopped before its first word is a message with nothing in it.
  const said = messages.filter((m) => m.parts.length > 0);
  const starts = said.flatMap((m, i) => (m.role === "user" ? [i] : []));
  const from = starts.find((start) => {
    const turns = said.slice(start);
    return (
      turns.length <= MESSAGES_MAX && bytesIn(conversationBody(turns)) <= CONVERSATION_MAX_BYTES
    );
  });
  return said.slice(from ?? starts.at(-1));
}
