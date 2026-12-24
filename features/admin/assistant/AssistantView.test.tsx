import type { ComponentProps } from "react";
import { APICallError } from "ai";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantView } from "./AssistantView";

const chat = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));
vi.mock("@ai-sdk/react", () => ({ useChat: () => chat.current }));
beforeEach(() => {
  chat.current = { messages: [], status: "ready" };
});

const draw = (over: Partial<ComponentProps<typeof AssistantView>> = {}) =>
  renderToStaticMarkup(
    <AssistantView greeting="Good morning, Robin" configured readsMarketing {...over} />
  );

const PROMPTS = [
  "Today&#x27;s briefing",
  "Open balances",
  "Last month&#x27;s results",
  "Trips missing a captain",
  "New leads this week",
];

describe("AssistantView, before the first message", () => {
  it("greets by the clock it's given, and names its prompts", () => {
    const html = draw();
    expect(html).toContain("Good morning, Robin");
    for (const name of [...PROMPTS, "Campaign results"]) expect(html).toContain(name);
  });

  it("offers no campaign results to someone who can't read them", () => {
    const html = draw({ readsMarketing: false });
    for (const name of PROMPTS) expect(html).toContain(name);
    expect(html).not.toContain("Campaign results");
  });

  it("says it isn't set up without naming the setting, and takes no message", () => {
    const html = draw({ configured: false });
    expect(html).toContain("KOS Agent isn&#x27;t set up yet.");
    expect(html).not.toContain("ANTHROPIC");
    expect(html).toMatch(/<textarea[^>]* disabled/);
  });
});

describe("AssistantView, once asked", () => {
  const question = { id: "q", role: "user", parts: [{ type: "text", text: "Any trips today?" }] };
  const answer = (...parts: object[]) => ({ id: "a", role: "assistant", parts });
  const searching = (state: string) => ({ type: "tool-search_trips", toolCallId: "t", state });
  const refused = (statusCode: number, message: string) =>
    new APICallError({ message, statusCode, url: "/api/admin/assistant", requestBodyValues: {} });

  it.each([
    [
      "an ended session",
      refused(401, '{"error":"Authentication required"}'),
      "Your session has ended. Sign in again.",
    ],
    [
      "someone who has lost the admin portal",
      refused(403, '{"error":"Admin access required"}'),
      "Your access level doesn&#x27;t include KOS Agent.",
    ],
    ["the route's own refusal", refused(429, "Too many messages."), "Too many messages."],
    ["a page from the host", refused(502, "<html>"), "KOS Agent couldn&#x27;t be reached."],
    ["a lost connection", new TypeError("fetch failed"), "KOS Agent couldn&#x27;t be reached."],
    ["an answer that broke off", new Error("KOS Agent is busy."), "KOS Agent is busy."],
  ])("says what went wrong for %s", (_, error, words) => {
    chat.current = { messages: [question], status: "error", error };
    const [, alert] = /role="alert"[^>]*>([^<]*)</.exec(draw()) ?? [];
    expect(alert).toContain(words);
  });

  it("shows a tool at work only while its answer is still coming", () => {
    const messages = [question, answer(searching("input-available"))];
    chat.current = { messages, status: "streaming" };
    expect(draw()).toContain("Searching trips…");
    expect(draw()).toContain("animate-spin");

    // Stopped by the person, cut by the clock, or the connection dropped.
    for (const status of ["ready", "error"]) {
      chat.current = { messages, status };
      expect(draw()).toContain("Searching trips stopped");
      expect(draw()).not.toContain("animate-spin");
    }
  });

  it("keeps the words of a tool that ended, whatever became of the answer", () => {
    chat.current = {
      messages: [question, answer(searching("output-available"), searching("output-error"))],
      status: "ready",
    };
    expect(draw()).toContain("Searched trips");
    expect(draw()).toContain("Searching trips failed");
  });

  it("offers to copy an answer once it's whole", () => {
    const messages = [question, answer({ type: "text", text: "Two trips today." })];
    chat.current = { messages, status: "streaming" };
    expect(draw()).not.toContain("Copy");
    chat.current = { messages, status: "ready" };
    expect(draw()).toContain("Copy");
  });
});
