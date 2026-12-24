import { APICallError, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { startAiUse } from "@/features/ai/ai-use.data";
import { AccessDenied } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { POST } from "./route";

/** One question to the KOS Agent, with Claude played by a script and every door stubbed. */

const model = vi.hoisted(() => ({ current: null as unknown }));
const left = vi.hoisted(() => ({ work: [] as Promise<unknown>[] }));
vi.mock("@ai-sdk/anthropic", () => ({ anthropic: () => model.current }));
vi.mock("next/server", () => ({ after: (work: Promise<unknown>) => void left.work.push(work) }));
vi.mock("@/features/ai/ai-use.data", () => ({ startAiUse: vi.fn() }));
vi.mock("@/features/settings/regions.data", () => ({ getRegionChoices: async () => [] }));
vi.mock("@/features/admin/assistant/tools", () => ({ assistantToolsFor: () => ({}) }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({ assertCan: vi.fn(), can: () => true }));

const finish = vi.fn(async () => {});
let people = 0;

type Finish = "stop" | "length" | "content-filter" | "tool-calls";
const usage = {
  inputTokens: { total: 100, noCache: 20, cacheRead: 80, cacheWrite: 0 },
  outputTokens: { total: 10, text: 10, reasoning: 0 },
};

const answers = (text: string, finishReason: Finish = "stop") =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: "stream-start", warnings: [] },
          { type: "response-metadata", modelId: "claude-served" },
          { type: "reasoning-start", id: "r" },
          { type: "reasoning-delta", id: "r", delta: "private thinking" },
          { type: "reasoning-end", id: "r" },
          { type: "text-start", id: "t" },
          { type: "text-delta", id: "t", delta: text },
          { type: "text-end", id: "t" },
          { type: "finish", finishReason: { unified: finishReason, raw: undefined }, usage },
        ],
      }),
    }),
  });

const ask = (text = "Any trips today?", signal?: AbortSignal) =>
  POST(
    new Request("https://example.com/api/admin/assistant", {
      method: "POST",
      signal,
      body: JSON.stringify({ messages: [{ role: "user", parts: [{ type: "text", text }] }] }),
    })
  );

/** The whole answer as sent, once the use log is written too. */
async function sent(response: Response): Promise<string> {
  const text = await response.text();
  await Promise.all(left.work);
  return text;
}

describe("the KOS Agent's route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    vi.spyOn(console, "error").mockImplementation(() => {});
    left.work = [];
    // Someone new each time: a person has five messages a minute.
    vi.mocked(assertCan).mockResolvedValue({ id: `p${++people}`, name: "Robin Lane" } as never);
    vi.mocked(startAiUse).mockResolvedValue({ finish });
  });

  it("streams the answer without its thinking, and writes down what it used", async () => {
    const mock = answers("Two trips.");
    model.current = mock;
    const body = await sent(await ask());
    expect(body).toContain("Two trips.");
    expect(body).not.toContain("private thinking");
    expect(body).not.toContain("endedShort");
    expect(finish.mock.calls).toEqual([
      [
        {
          outcome: "OK",
          model: "claude-served",
          inputTokens: 100,
          outputTokens: 10,
          cachedTokens: 80,
        },
      ],
    ]);

    const [call] = mock.doStreamCalls;
    expect(call.maxOutputTokens).toBe(8000);
    expect(call.temperature).toBeUndefined();
    expect(call.providerOptions?.anthropic).toMatchObject({
      effort: "medium",
      fallbacks: "default",
    });
    // Who asks and the date stay out of the part that is kept between questions.
    const [instructions, context, question] = call.prompt;
    expect(instructions.role).toBe("system");
    expect(JSON.stringify(instructions)).not.toContain("Robin");
    expect(JSON.stringify(context)).toContain("Robin");
    expect(JSON.stringify(question)).toContain("Any trips today?");
  });

  it.each([
    ["length", "CUT_OFF"],
    ["content-filter", "REFUSED"],
  ] as const)("says so when an answer ended with %s", async (reason, outcome) => {
    model.current = answers("Two tr", reason);
    expect(await sent(await ask())).toContain(`"endedShort":"${outcome}"`);
    expect(finish).toHaveBeenCalledWith(expect.objectContaining({ outcome, outputTokens: 10 }));
  });

  it("gives a plain sentence for an error on Claude's side, never its words", async () => {
    model.current = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: "secret words from the provider",
          url: "https://example.com",
          requestBodyValues: { question: "secret question" },
          statusCode: 400,
        });
      },
    });
    const body = await sent(await ask());
    expect(body).toContain("KOS Agent isn't available right now.");
    expect(body).not.toContain("secret");
    expect(finish).toHaveBeenCalledWith(expect.objectContaining({ outcome: "FAILED" }));
    expect(vi.mocked(console.error).mock.calls).toEqual([
      ["[kos-agent] no answer:", "FAILED", 400],
    ]);
  });

  it("stops Claude and closes the use when the reader leaves", async () => {
    const reader = new AbortController();
    const stopped = vi.fn();
    model.current = new MockLanguageModelV4({
      doStream: async ({ abortSignal }) => {
        abortSignal?.addEventListener("abort", stopped);
        return { stream: new ReadableStream() };
      },
    });
    const response = await ask(undefined, reader.signal);
    const body = response.body!.getReader();
    await body.read();
    await vi.waitFor(() =>
      expect((model.current as MockLanguageModelV4).doStreamCalls).toHaveLength(1)
    );
    reader.abort();
    await body.cancel();
    await Promise.all(left.work);
    expect(stopped).toHaveBeenCalled();
    expect(finish.mock.calls).toEqual([[expect.objectContaining({ outcome: "OK" })]]);
  });

  it("refuses in plain words before Claude is asked", async () => {
    model.current = null;
    vi.mocked(startAiUse).mockResolvedValueOnce(null);
    const limit = await ask();
    expect([limit.status, await limit.text()]).toEqual([
      429,
      "Today's limit has been reached. It resets at midnight ET.",
    ]);

    vi.mocked(startAiUse).mockClear();
    const long = await ask("x".repeat(2001));
    expect([long.status, await long.text()]).toEqual([
      400,
      "Keep each message under 2,000 characters.",
    ]);

    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const off = await ask();
    expect([off.status, await off.text()]).toEqual([503, "KOS Agent isn't set up yet."]);

    vi.mocked(assertCan).mockRejectedValueOnce(new AccessDenied());
    expect((await ask()).status).toBe(403);
    expect(startAiUse).not.toHaveBeenCalled();
  });

  it("holds one person to five messages a minute", async () => {
    vi.mocked(assertCan).mockResolvedValue({ id: "same", name: "Robin" } as never);
    vi.mocked(startAiUse).mockResolvedValue(null);
    for (let i = 0; i < 5; i += 1) await ask();
    expect(startAiUse).toHaveBeenCalledTimes(5);
    const sixth = await ask();
    expect([sixth.status, await sixth.text()]).toEqual([
      429,
      "Too many messages. Wait a minute, then try again.",
    ]);
    expect(startAiUse).toHaveBeenCalledTimes(5);
  });
});
