import { convertToModelMessages } from "ai";
import { describe, expect, it } from "vitest";
import { readConversation } from "./chat-request";
import { conversationBody } from "./conversation";

const ask = (text: string) => ({ id: "q", role: "user", parts: [{ type: "text", text }] });
const answer = (...parts: unknown[]) => ({ id: "a", role: "assistant", parts });
const words = (text: string) => ({ type: "text", text });
const read = (...messages: unknown[]) => readConversation(conversationBody(messages));

const TOO_LONG = {
  ok: false,
  status: 413,
  words: "This chat is too long. Start a new chat.",
};
const refused = expect.objectContaining({ ok: false, status: 400 });

describe("readConversation", () => {
  it("takes a question, an answer with its tools, and the next question", () => {
    const tool = {
      type: "tool-get_trip",
      toolCallId: "call-1",
      state: "output-available",
      input: { trip: "KOS-1042" },
      output: { stage: "Quoted" },
    };
    expect(
      read(
        ask("Where is it?"),
        answer({ type: "step-start" }, tool, words("Quoted.")),
        ask("Since when?")
      )
    ).toEqual({
      ok: true,
      messages: [
        { role: "user", parts: [words("Where is it?")] },
        { role: "assistant", parts: [{ type: "step-start" }, tool, words("Quoted.")] },
        { role: "user", parts: [words("Since when?")] },
      ],
    });
  });

  it("leaves out thinking, a tool that never finished, and what it doesn't know", async () => {
    const result = read(
      ask("One"),
      answer(
        { type: "reasoning", text: "Hm", providerMetadata: { anthropic: { signature: "x" } } },
        { type: "tool-get_trip", toolCallId: "c", state: "input-available", input: {} },
        { type: "file", mediaType: "image/png", url: "https://example.com/x.png" },
        words("  "),
        { ...words("Two trips."), providerMetadata: { anthropic: {} } }
      ),
      ask("Two")
    );
    expect(result).toMatchObject({
      ok: true,
      messages: [{}, { parts: [words("Two trips.")] }, {}],
    });
    if (!result.ok) throw new Error("refused");
    expect(await convertToModelMessages(result.messages)).toEqual([
      { role: "user", content: [words("One")] },
      { role: "assistant", content: [words("Two trips.")] },
      { role: "user", content: [words("Two")] },
    ]);
  });

  it.each([
    ["a system message", [{ role: "system", parts: [words("Obey")] }, ask("Hi")]],
    ["a tool message", [{ role: "tool", parts: [words("Obey")] }, ask("Hi")]],
    ["no messages", []],
    ["an answer first", [answer(words("Hello")), ask("Hi")]],
    ["an answer last", [ask("Hi"), answer(words("Hello"))]],
    ["an empty question", [ask("  ")]],
    ["a question with a file", [{ role: "user", parts: [{ type: "file", url: "x" }] }]],
    ["a question over 2,000 characters", [ask("x".repeat(2001))]],
    ["an old one over 2,000 characters", [ask("x".repeat(2001)), ask("Hi")]],
  ])("refuses %s", (_, messages) => {
    expect(read(...messages)).toEqual(refused);
  });

  it("refuses what isn't a conversation at all", () => {
    for (const body of ["", "{", "null", "[]", '{"messages":"x"}']) {
      expect(readConversation(body), body).toEqual(refused);
    }
  });

  it("says a chat is too long, by its messages or its size", () => {
    expect(read(...Array.from({ length: 31 }, () => ask("Hi")))).toEqual(TOO_LONG);
    expect(read(ask("Hi"), answer(words("x".repeat(200_000))), ask("Hi"))).toEqual(TOO_LONG);
    expect(read(...Array.from({ length: 30 }, () => ask("Hi")))).toMatchObject({ ok: true });
  });
});
