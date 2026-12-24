import { APICallError, RetryError, type FinishReason } from "ai";
import type { AiFailure } from "./ask-claude";

/**
 * What a failed call to Claude means. `status` is all of the error that may be logged: the rest of
 * it holds the request and the answer.
 */
export function providerFailure(error: unknown): { outcome: AiFailure; status: number | null } {
  const cause = RetryError.isInstance(error) ? error.lastError : error;
  const status = APICallError.isInstance(cause) ? (cause.statusCode ?? null) : null;
  return { outcome: outcomeOf(cause, status), status };
}

function outcomeOf(cause: unknown, status: number | null): AiFailure {
  if (status === 429 || status === 529) return "BUSY";
  if (status === 408 || status === 504) return "TIMED_OUT";
  if (status !== null && status >= 400 && status < 500) return "FAILED";
  if (status !== null) return "UNUSABLE";
  // No status: our own time limit, or a connection that dropped. Claude may have done the work.
  const timedOut = cause instanceof Error && ["TimeoutError", "AbortError"].includes(cause.name);
  return timedOut || APICallError.isInstance(cause) ? "TIMED_OUT" : "UNUSABLE";
}

/** What an answer that ended before it was done means. Null when it ended by itself. */
export function endedShort(finishReason: FinishReason | undefined): AiFailure | null {
  switch (finishReason) {
    case "stop":
      return null;
    case "content-filter":
      return "REFUSED";
    // Still asking for tools: the agent ran out of steps.
    case "length":
    case "tool-calls":
      return "CUT_OFF";
    default:
      return "UNUSABLE";
  }
}
