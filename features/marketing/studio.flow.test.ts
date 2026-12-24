import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { DEFAULT_VOICE } from "./domain/brand";
import type { KeptIdea } from "./queries/studio.reads";
import type { StudioFacts } from "./studio.types";
import type { Brief, ModelPost, PostIdea } from "./studio.validation";

/** Asking the model and keeping its answer, with the model, the database and the use log stood in. */
const m = vi.hoisted(() => ({
  askClaude: vi.fn(),
  runUseCase: vi.fn(),
  finish: vi.fn(),
  /** What happened, in order. */
  steps: [] as string[],
}));

vi.mock("@/features/ai/ask-claude", () => ({ askClaude: m.askClaude }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("./use-cases/studio", () => ({ keepRun: "keepRun", reviseKeptIdea: "reviseKeptIdea" }));

const { generateIdeasFlow, reviseIdeaFlow, writeCaptionFlow } = await import("./studio.flow");

const ROBIN: StaffActor = { kind: "STAFF", userId: "robin", roles: ["marketing"] };
const USE = { model: "claude-served", inputTokens: 900, outputTokens: 80, cachedTokens: 700 };

const facts: StudioFacts = {
  today: "2026-12-24",
  keyDates: [],
  voice: DEFAULT_VOICE,
  boats: [],
  offers: [],
  campaigns: [],
  posts: [],
  takenDays: [],
};
const brief: Brief = {
  kind: "POST",
  about: "Sunset cruises",
  theme: null,
  boatId: null,
  offerId: null,
  keyDate: null,
  channels: ["TIKTOK"],
};
const post: ModelPost = {
  title: "Sunset",
  format: "REEL",
  channels: ["TIKTOK"],
  day: "2026-12-30",
  minutes: null,
  caption: "Golden hour.",
  hashtags: [],
  visual: "",
  boat: null,
  offerCode: null,
};

/** The model's answer, or the failure it ends in. */
const answers = (answer: object) =>
  m.askClaude.mockImplementation(async ({ onUse }) => {
    m.steps.push("asked");
    onUse(USE);
    return answer;
  });

const generate = () =>
  generateIdeasFlow({ facts, regions: ["miami"], finish: m.finish, brief }, ROBIN);

beforeEach(() => {
  vi.clearAllMocks();
  m.steps = [];
  m.runUseCase.mockImplementation(async (useCase: string) => {
    m.steps.push(useCase);
    return "kept";
  });
  m.finish.mockImplementation(async () => void m.steps.push("finished"));
});

describe("generateIdeasFlow", () => {
  it("asks outside any transaction, keeps the clean ideas at once, then writes down the use", async () => {
    answers({ ok: true, value: { ideas: [post, { ...post, caption: "" }] } });
    expect(await generate()).toEqual({ ok: true, value: "kept" });
    expect(m.steps).toEqual(["asked", "keepRun", "finished"]);
    const contents = [expect.objectContaining({ kind: "POST", title: "Sunset" })];
    expect(m.runUseCase).toHaveBeenCalledExactlyOnceWith(
      "keepRun",
      { topic: "Sunset cruises", contents },
      ROBIN
    );
    expect(m.finish).toHaveBeenCalledExactlyOnceWith({ outcome: "OK", ...USE });
    expect(m.askClaude.mock.calls[0][0].prompt).toContain("Brief: Sunset cruises");
  });

  it("keeps nothing of an answer that failed, and says how it ended", async () => {
    answers({ ok: false, outcome: "REFUSED" });
    expect(await generate()).toEqual({ ok: false, outcome: "REFUSED" });
    expect(m.runUseCase).not.toHaveBeenCalled();
    expect(m.finish).toHaveBeenCalledExactlyOnceWith({ outcome: "REFUSED", ...USE });
  });

  it("counts an answer with nothing to use in it as unusable", async () => {
    answers({ ok: true, value: { ideas: [{ ...post, title: " " }] } });
    expect(await generate()).toEqual({ ok: false, outcome: "UNUSABLE" });
    expect(m.finish).toHaveBeenCalledExactlyOnceWith({ outcome: "UNUSABLE", ...USE });
  });

  it("writes down the use of an answer that couldn't be kept", async () => {
    answers({ ok: true, value: { ideas: [post] } });
    m.runUseCase.mockRejectedValue(new Error("no database"));
    await expect(generate()).rejects.toThrow("no database");
    expect(m.finish).toHaveBeenCalledExactlyOnceWith({ outcome: "OK", ...USE });
  });
});

describe("reviseIdeaFlow", () => {
  it("keeps one idea in the old one's place, on another channel when asked", async () => {
    const { hashtags: _tags, boat: _boat, ...kept } = post;
    const content: PostIdea = {
      ...kept,
      kind: "POST",
      channels: ["INSTAGRAM"],
      boatId: null,
      boatName: null,
      imageUrl: null,
    };
    const idea: KeptIdea = {
      id: "idea-1",
      runId: "run-1",
      topic: "",
      content,
      savedAt: null,
      createdAt: new Date(),
      campaignId: null,
      post: null,
    };
    answers({ ok: true, value: { ideas: [post, post] } });
    await reviseIdeaFlow(
      { facts, regions: [], finish: m.finish, idea, changes: "For TikTok" },
      ROBIN
    );
    expect(m.runUseCase).toHaveBeenCalledExactlyOnceWith(
      "reviseKeptIdea",
      {
        ideaId: "idea-1",
        was: content,
        content: expect.objectContaining({ channels: ["TIKTOK"] }),
      },
      ROBIN
    );
  });
});

describe("writeCaptionFlow", () => {
  const write = () =>
    writeCaptionFlow({
      facts: {
        today: "2026-12-24",
        voice: { ...DEFAULT_VOICE, hashtags: ["kosyachts"] },
        boat: null,
        campaign: null,
      },
      post: {
        title: "Sunset",
        channels: ["INSTAGRAM"],
        format: null,
        visual: "",
        day: null,
        campaignId: null,
        imageUrl: null,
        caption: "",
      },
      finish: m.finish,
    });

  it("gives the caption with the team's hashtags, and keeps nothing", async () => {
    answers({ ok: true, value: { caption: "Golden hour — again.", hashtags: ["miami"] } });
    expect(await write()).toEqual({
      ok: true,
      value: "Golden hour, again.\n\n#kosyachts #miami",
    });
    expect(m.runUseCase).not.toHaveBeenCalled();
  });

  it("counts an empty one as unusable", async () => {
    answers({ ok: true, value: { caption: "", hashtags: ["miami"] } });
    expect(await write()).toEqual({ ok: false, outcome: "UNUSABLE" });
  });
});
