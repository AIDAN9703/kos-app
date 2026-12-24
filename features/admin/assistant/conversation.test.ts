import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import {
  bytesIn,
  CONVERSATION_MAX_BYTES,
  conversationBody,
  MESSAGES_MAX,
  recentTurns,
} from "./conversation";

type Said = Pick<UIMessage, "role" | "parts">;
const say = (role: "user" | "assistant", text: string): Said => ({
  role,
  parts: [{ type: "text", text }],
});
const turns = (count: number, answer = "Two trips."): Said[] =>
  Array.from({ length: count }, (_, i) => [
    say("user", `Question ${i}`),
    say("assistant", answer),
  ]).flat();

describe("recentTurns", () => {
  it("sends a short conversation whole", () => {
    const all = [...turns(3), say("user", "And now?")];
    expect(recentTurns(all)).toEqual(all);
  });

  it("cuts whole turns off the start, so a question comes first", () => {
    const kept = recentTurns([...turns(20), say("user", "And now?")]);
    expect(kept.length).toBeLessThanOrEqual(MESSAGES_MAX);
    expect(kept[0]).toEqual(say("user", "Question 6"));
    expect(kept.at(-1)).toEqual(say("user", "And now?"));
  });

  it("cuts by size too, down to the question alone", () => {
    const long = "é".repeat(CONVERSATION_MAX_BYTES / 5);
    const kept = recentTurns([...turns(4, long), say("user", "And now?")]);
    expect(kept).toHaveLength(5);
    expect(bytesIn(conversationBody(kept))).toBeLessThanOrEqual(CONVERSATION_MAX_BYTES);

    const huge = "x".repeat(CONVERSATION_MAX_BYTES);
    expect(recentTurns([...turns(1, huge), say("user", "And now?")])).toEqual([
      say("user", "And now?"),
    ]);
  });

  it("leaves out an answer stopped before its first word", () => {
    const stopped: Said = { role: "assistant", parts: [] };
    expect(recentTurns([say("user", "First"), stopped, say("user", "Second")])).toEqual([
      say("user", "First"),
      say("user", "Second"),
    ]);
  });
});
