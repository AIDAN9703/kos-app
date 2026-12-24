import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Tx } from "@/database/client";
import type { Actor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx } from "@/shared/lib/use-case";
import { DEFAULT_VOICE } from "../domain/brand";
import type { BrandVoice, EmailIdea, KeptPost, PostIdea } from "../studio.validation";

/** The ideas kept and used, against rows in memory. The queries themselves are test/db/idea-studio.test.ts. */
type Row = Record<string, unknown> & { id: string };
const store = vi.hoisted(() => ({
  ideas: [] as Row[],
  posts: [] as Row[],
  campaigns: [] as Row[],
  offers: {} as Record<string, Record<string, unknown>>,
  taken: [] as string[],
  listed: true,
  untouched: [] as string[],
  removed: [] as string[],
  voice: null as unknown,
  saved: [] as unknown[],
  events: [] as Record<string, unknown>[],
}));

vi.mock("@/features/history/log", () => ({
  logEvent: async (_ctx: unknown, e: Record<string, unknown>) => void store.events.push(e),
}));
vi.mock("@/features/offers/queries/offers.reads", () => ({
  getOfferSummary: async (_q: unknown, id: string) => store.offers[id] ?? null,
}));
vi.mock("../queries/campaigns.writes", () => ({
  insertCampaign: async (_tx: unknown, row: Record<string, unknown>) => {
    const id = `campaign-${store.campaigns.length + 1}`;
    store.campaigns.push({ ...row, id });
    return id;
  },
}));
vi.mock("../queries/social-posts.writes", () => ({
  insertSocialPost: async (_tx: unknown, row: Record<string, unknown>) => {
    const id = `post-${store.posts.length + 1}`;
    store.posts.push({ ...row, id });
    return id;
  },
}));
vi.mock("./social-posts", () => ({
  deleteSocialPost: async (_ctx: unknown, { postId }: { postId: string }) =>
    void store.removed.push(postId),
}));
vi.mock("../queries/studio.reads", () => ({
  isBoatListed: async () => store.listed,
  takenDays: async () => store.taken,
  untouchedPosts: async (_q: unknown, ids: string[]) =>
    ids.filter((id) => store.untouched.includes(id)),
}));
vi.mock("../queries/studio.writes", () => ({
  insertIdeas: async (_tx: unknown, rows: Row[]) => void store.ideas.push(...rows),
  pruneRuns: vi.fn(),
  lockIdeas: async (_tx: unknown, ids: string[], userId: string) =>
    store.ideas
      .filter((i) => ids.includes(i.id) && (i.createdByUserId === userId || i.savedAt))
      .sort((a, b) => a.id.localeCompare(b.id)),
  updateIdea: async (_tx: unknown, id: string, patch: object) =>
    void Object.assign(store.ideas.find((i) => i.id === id)!, patch),
  removeIdea: async (_tx: unknown, id: string) => {
    store.ideas = store.ideas.filter((i) => i.id !== id);
  },
  lockBrandVoice: async () => store.voice ?? DEFAULT_VOICE,
  updateBrandVoice: async (_tx: unknown, voice: unknown) => {
    store.voice = voice;
    store.saved.push(voice);
  },
}));

const useCases = await import("./studio");

/** A Thursday, noon in Miami. */
const NOW = new Date("2026-12-24T17:00:00Z");
const robin: Actor = { kind: "STAFF", userId: "robin", roles: ["marketing"] };
const dana: Actor = { ...robin, userId: "dana" };
const ctx = (actor: Actor = robin): Ctx => ({ tx: {} as Tx, actor, now: NOW, after: () => {} });

const keptPost: KeptPost = {
  title: "Sunset",
  format: "REEL",
  channels: ["INSTAGRAM", "TIKTOK"],
  day: "2026-12-30",
  minutes: 1080,
  caption: "Golden hour.\n\n#miami",
  visual: "The bow.",
  boatId: "boat-1",
  boatName: "Marlin",
  imageUrl: "https://example.com/1.jpg",
  offerCode: null,
};
const post: PostIdea = { kind: "POST", ...keptPost };
const email: EmailIdea = {
  kind: "EMAIL",
  title: "January on the water",
  angle: "For past guests.",
  subject: "January is open",
  previewText: "Pick a day.",
  heading: "January",
  body: "Hi {{first_name}},\n\nCome out.",
  buttonLabel: "See this boat",
  day: "2026-12-29",
  sms: "January days are open.",
  boatId: "boat-1",
  boatName: "Marlin",
  imageUrl: "https://example.com/1.jpg",
  offerId: null,
  offerCode: null,
  posts: [keptPost, { ...keptPost, title: "The crew", day: null }],
};
const idea = (id: string, over: Record<string, unknown> = {}): Row => ({
  id,
  runId: "run-1",
  position: 0,
  topic: "Sunset cruises",
  content: post,
  savedAt: null,
  campaignId: null,
  socialPostId: null,
  createdByUserId: "robin",
  ...over,
});
const holiday = (over: object = {}) => ({
  id: "offer-1",
  code: "HOLIDAY",
  openTo: "ANYONE",
  status: "LIVE",
  ...over,
});

beforeEach(() => {
  Object.assign(store, {
    ideas: [idea("a")],
    posts: [],
    campaigns: [],
    offers: { "offer-1": holiday() },
    taken: [],
    listed: true,
    untouched: [],
    removed: [],
    voice: null,
    saved: [],
    events: [],
  });
});

describe("who an idea is for", () => {
  const uses = [
    (actor: Actor) => useCases.saveIdea(ctx(actor), { ideaId: "a", saved: true }),
    (actor: Actor) =>
      useCases.reviseKeptIdea(ctx(actor), { ideaId: "a", was: post, content: post }),
    (actor: Actor) => useCases.planIdeas(ctx(actor), { ideaIds: ["a"] }),
    (actor: Actor) => useCases.createCampaignFromIdea(ctx(actor), { ideaId: "a" }),
    (actor: Actor) => useCases.deleteIdea(ctx(actor), { ideaId: "a" }),
  ];

  it("isn't there for someone else until it's saved", async () => {
    for (const use of uses) await expect(use(dana)).rejects.toMatchObject({ status: 404 });
    expect(store.posts).toEqual([]);
    store.ideas = [idea("a", { savedAt: NOW })];
    await useCases.planIdeas(ctx(dana), { ideaIds: ["a"] });
    expect(store.posts).toHaveLength(1);
  });

  it("needs marketing:send, and a person", async () => {
    for (const actor of [
      { ...robin, roles: ["finance"] },
      { kind: "GUEST", userId: "robin" },
      { kind: "SYSTEM", reason: "test" },
    ] as Actor[]) {
      for (const use of uses) await expect(use(actor)).rejects.toThrow(AccessDenied);
    }
  });
});

describe("reviseKeptIdea", () => {
  const content: PostIdea = { ...post, title: "Sunset, shorter" };
  const revise = (actor: Actor, after = content) =>
    useCases.reviseKeptIdea(ctx(actor), { ideaId: "a", was: { ...post }, content: after });

  it("takes the old one's place", async () => {
    expect(await revise(robin)).toEqual({ ideaId: "a" });
    expect(store.ideas).toEqual([expect.objectContaining({ id: "a", content })]);
  });

  it("stands beside one that was used, saved when that one was", async () => {
    store.ideas = [idea("a", { socialPostId: "post-1", savedAt: new Date(0), position: 2 })];
    const { ideaId } = await revise(dana);
    expect(store.ideas).toHaveLength(2);
    expect(store.ideas[0].content).toBe(post);
    expect(store.ideas[1]).toMatchObject({
      id: ideaId,
      runId: "run-1",
      position: 2,
      savedAt: NOW,
      createdByUserId: "dana",
      content,
    });
    expect(store.ideas[1]).not.toHaveProperty("socialPostId");
  });

  it("stands beside one that someone else revised meanwhile, so neither is lost", async () => {
    store.ideas = [idea("a", { savedAt: new Date(0) })];
    const calmer: PostIdea = { ...post, title: "Sunset, calmer" };
    expect(await revise(robin)).toEqual({ ideaId: "a" });
    const { ideaId } = await revise(dana, calmer);
    expect(ideaId).not.toBe("a");
    expect(store.ideas.map((i) => i.content)).toEqual([content, calmer]);
  });
});

describe("planIdeas", () => {
  it("makes a planned post from each, in the ideas' order, each on a day of its own", async () => {
    store.taken = ["2026-12-30"];
    store.ideas = [
      idea("a", { content: { ...post, day: null } }),
      idea("b"),
      idea("c", { content: { ...post, day: "2026-12-01" } }),
    ];
    const planned = await useCases.planIdeas(ctx(), { ideaIds: ["b", "a", "c"] });
    expect(planned.posts.map((post) => post.id)).toEqual(["post-1", "post-2", "post-3"]);
    expect(planned.posts[0].month).toBe("2026-12");
    expect(store.posts.map((p) => p.day)).toEqual(["2026-12-31", "2026-12-25", "2026-12-26"]);
    expect(store.ideas.map((i) => i.socialPostId)).toEqual(["post-2", "post-1", "post-3"]);
    expect(store.posts[0]).toMatchObject({
      title: "Sunset",
      format: "REEL",
      channels: ["INSTAGRAM", "TIKTOK"],
      minutes: 1080,
      caption: "Golden hour.\n\n#miami",
      visual: "The bow.",
      imageUrl: "https://example.com/1.jpg",
      campaignId: null,
      createdByUserId: "robin",
    });
  });

  it("makes none from an email idea, or a second time", async () => {
    store.ideas = [idea("a", { content: email })];
    await expect(useCases.planIdeas(ctx(), { ideaIds: ["a"] })).rejects.toThrow(
      "Create a campaign"
    );
    store.ideas = [idea("a"), idea("b", { socialPostId: "post-9" })];
    await expect(useCases.planIdeas(ctx(), { ideaIds: ["a", "b"] })).rejects.toThrow(ConflictError);
    expect(store.posts).toEqual([]);
  });
});

describe("undoPlan", () => {
  it("takes the posts off, all of them or none", async () => {
    store.untouched = ["post-1", "post-2"];
    await useCases.undoPlan(ctx(), { postIds: ["post-1", "post-2"] });
    expect(store.removed).toEqual(["post-1", "post-2"]);
    await expect(useCases.undoPlan(ctx(), { postIds: ["post-2", "post-3"] })).rejects.toThrow(
      ConflictError
    );
    expect(store.removed).toHaveLength(2);
  });
});

describe("createCampaignFromIdea", () => {
  const create = async (content: EmailIdea) => {
    store.ideas = [idea("a", { content })];
    return useCases.createCampaignFromIdea(ctx(), { ideaId: "a" });
  };

  it("makes one draft with the email, its day and its posts, and no SMS", async () => {
    store.taken = ["2026-12-29"];
    expect(await create(email)).toEqual({ campaignId: "campaign-1" });
    expect(await useCases.createCampaignFromIdea(ctx(), { ideaId: "a" })).toEqual({
      campaignId: "campaign-1",
    });
    expect(store.campaigns).toEqual([
      {
        id: "campaign-1",
        name: "January on the water",
        createdBy: "robin",
        now: NOW,
        content: {
          subject: "January is open",
          previewText: "Pick a day.",
          heading: "January",
          body: "Hi {{first_name}},\n\nCome out.",
          imageUrl: "https://example.com/1.jpg",
          buttonLabel: "See this boat",
          buttonUrl: "https://www.kosyachts.com/boats/boat-1",
          offerId: null,
          textBody: "",
        },
        plannedFor: "2026-12-30",
      },
    ]);
    // The first post's own day went to the email; the second named none, so it follows it.
    expect(store.posts.map((p) => [p.title, p.day, p.campaignId])).toEqual([
      ["Sunset", "2026-12-31", "campaign-1"],
      ["The crew", "2027-01-01", "campaign-1"],
    ]);
  });

  it("carries the offer while it can go in an email, whose own button it leaves alone", async () => {
    const withOffer = { ...email, offerId: "offer-1", offerCode: "HOLIDAY", buttonLabel: null };
    await create(withOffer);
    expect(store.campaigns[0].content).toMatchObject({
      offerId: "offer-1",
      buttonLabel: null,
      buttonUrl: null,
    });
    for (const over of [{ status: "ENDED" }, { openTo: "PICKED" }]) {
      store.offers = { "offer-1": holiday(over) };
      await create(withOffer);
      expect(store.campaigns.at(-1)!.content).toMatchObject({
        offerId: null,
        buttonLabel: "See this boat",
        buttonUrl: "https://www.kosyachts.com/boats/boat-1",
      });
    }
  });

  it("sends people to every boat when there's no boat, or it isn't listed any more", async () => {
    store.listed = false;
    await create(email);
    await create({ ...email, boatId: null, buttonLabel: null, day: null });
    expect(store.campaigns.map((c) => c.content)).toMatchObject([
      { buttonLabel: "See the boats", buttonUrl: "https://www.kosyachts.com/boats/search" },
      { buttonLabel: "See the boats", buttonUrl: "https://www.kosyachts.com/boats/search" },
    ]);
    expect(store.campaigns[1].plannedFor).toBeNull();
  });

  it("makes none from a post idea", async () => {
    await expect(useCases.createCampaignFromIdea(ctx(), { ideaId: "a" })).rejects.toThrow(
      "Add this idea to the calendar"
    );
  });
});

describe("saveBrandVoice", () => {
  const calm: BrandVoice = { voice: "Calm", avoid: "", samples: [], hashtags: ["kosyachts"] };
  const save = (voice: BrandVoice) => useCases.saveBrandVoice(ctx(), { voice });

  it("is kept and logged on whoever changed it, once", async () => {
    await save(calm);
    await save({ ...calm });
    expect(store.saved).toEqual([calm]);
    expect(store.events).toEqual([
      expect.objectContaining({ subjectUserId: "robin", before: DEFAULT_VOICE, after: calm }),
    ]);
  });

  it("goes back to the one in the code when it's emptied, or typed again", async () => {
    await save(calm);
    await save({ voice: "", avoid: "", samples: [], hashtags: [] });
    await save(calm);
    await save({ ...DEFAULT_VOICE });
    expect(store.saved).toEqual([calm, null, calm, null]);
  });
});
