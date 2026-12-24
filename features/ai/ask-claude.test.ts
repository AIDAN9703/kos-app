import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { askClaude } from "./ask-claude";

/** One question to Claude, with the model played by a script. Nothing leaves the machine. */

const model = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: () => model.current }));

type Reply = { text: string; finish?: "stop" | "length" | "content-filter" | "error" } | Error;

function plays(...replies: Reply[]): MockLanguageModelV4 {
  const mock = new MockLanguageModelV4({
    doGenerate: async () => {
      const reply = replies.shift();
      if (!reply) throw new Error("Asked once too often.");
      if (reply instanceof Error) throw reply;
      return {
        content: [{ type: "text", text: reply.text }],
        finishReason: { unified: reply.finish ?? "stop", raw: undefined },
        usage: {
          inputTokens: { total: 100, noCache: 20, cacheRead: 80, cacheWrite: 0 },
          outputTokens: { total: 10, text: 10, reasoning: 0 },
        },
        response: { modelId: "claude-served" },
        warnings: [],
      };
    },
  });
  model.current = mock;
  return mock;
}

const refusedWith = (statusCode: number) =>
  new APICallError({
    message: "secret words from the provider",
    url: "https://example.com",
    requestBodyValues: {},
    statusCode,
  });

const onUse = vi.fn();
const ask = () =>
  askClaude({
    instructions: "Be brief.",
    prompt: "Name a day.",
    schema: z.object({ day: z.string() }),
    maxOutputTokens: 500,
    onUse,
  });

const GOOD = { text: '{"day":"Friday"}' };

describe("askClaude", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("answers in the shape asked for, and says what it used", async () => {
    const mock = plays(GOOD);
    expect(await ask()).toEqual({ ok: true, value: { day: "Friday" } });
    expect(onUse.mock.calls).toEqual([
      [{ model: "claude-served", inputTokens: 100, outputTokens: 10, cachedTokens: 80 }],
    ]);
    const [call] = mock.doGenerateCalls;
    expect(call.maxOutputTokens).toBe(500);
    expect(call.providerOptions?.anthropic).toEqual({ effort: "medium", fallbacks: "default" });
    expect(call.temperature).toBeUndefined();
    expect(call.toolChoice).toEqual({ type: "auto" });
    expect(call.prompt[0]).toMatchObject({
      role: "system",
      content: "Be brief.",
      providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
    });
  });

  it("asks once more for an answer it can't use, and adds up both tries", async () => {
    plays({ text: '{"day":4}' }, GOOD);
    expect(await ask()).toEqual({ ok: true, value: { day: "Friday" } });
    expect(onUse).toHaveBeenCalledTimes(1);
    expect(onUse.mock.calls[0][0]).toMatchObject({ inputTokens: 200, outputTokens: 20 });
  });

  it("gives up after the second", async () => {
    plays({ text: "not JSON" }, { text: "" }, GOOD);
    expect(await ask()).toEqual({ ok: false, outcome: "UNUSABLE" });
    expect(onUse.mock.calls[0][0]).toMatchObject({ inputTokens: 200 });
  });

  it.each([
    ["length", '{"day":"Fri', "CUT_OFF"],
    // Whole JSON, but it was stopped all the same.
    ["length", GOOD.text, "CUT_OFF"],
    ["content-filter", "", "REFUSED"],
    ["content-filter", GOOD.text, "REFUSED"],
  ] as const)("doesn't ask again when it stopped for %s (%s)", async (finish, text, outcome) => {
    plays({ text, finish }, GOOD);
    expect(await ask()).toEqual({ ok: false, outcome });
    expect(onUse.mock.calls[0][0]).toMatchObject({ inputTokens: 100, outputTokens: 10 });
  });

  it("throws away an answer Claude itself marked as out of shape", async () => {
    plays({ text: GOOD.text, finish: "error" }, { text: GOOD.text, finish: "error" });
    expect(await ask()).toEqual({ ok: false, outcome: "UNUSABLE" });
  });

  it.each([
    [429, "BUSY"],
    [529, "BUSY"],
    [400, "FAILED"],
    [401, "FAILED"],
  ])("doesn't ask again after a %i, and logs its number only", async (status, outcome) => {
    plays(refusedWith(status), GOOD);
    expect(await ask()).toEqual({ ok: false, outcome });
    expect(onUse.mock.calls[0][0]).toMatchObject({ inputTokens: 0, outputTokens: 0 });
    expect(vi.mocked(console.error).mock.calls).toEqual([["[ai] no answer:", outcome, status]]);
  });

  it("asks once more after an error on Claude's side", async () => {
    plays(refusedWith(500), GOOD);
    expect(await ask()).toEqual({ ok: true, value: { day: "Friday" } });
  });
});
