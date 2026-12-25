import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  aiUses,
  appSettings,
  events,
  ideas,
  marketingCampaigns,
  socialPosts,
} from "@/database/schema";
import { DEFAULT_VOICE } from "@/features/marketing/domain/brand";
import { getCampaign } from "@/features/marketing/queries/campaigns.reads";
import { listSocialPosts } from "@/features/marketing/queries/social-posts.reads";
import {
  getBrandVoice,
  getIdea,
  lastSentCampaigns,
  listRecentIdeas,
  listSavedIdeas,
  smsOfIdeaFor,
  takenDays,
  type KeptIdea,
} from "@/features/marketing/queries/studio.reads";
import type { EmailIdea, IdeaContent, PostIdea } from "@/features/marketing/studio.validation";
import {
  createCampaign,
  deleteCampaignDraft,
  saveSocialPost,
} from "@/features/marketing/use-cases";
import * as studio from "@/features/marketing/use-cases/studio";
import { createOffer, turnOffer } from "@/features/offers/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { teamToday } from "@/shared/domain/local-time";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeStaff, sessionOf, unique } from "./setup";

/** Idea Studio against a real database. The model is stood in: nothing is asked of Claude. */
const m = vi.hoisted(() => ({ user: null as SessionUser | null, askClaude: vi.fn() }));

vi.mock("@/features/ai/ask-claude", () => ({ askClaude: m.askClaude }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      if (!m.user) throw new Denied("Not authenticated", 401);
      if (!rolesCan(m.user.roles, asked)) throw new Denied();
      return m.user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
  };
});

// The list is kept in Next's cache, which isn't here.
vi.mock("@/features/settings/regions.data", async () => {
  const { db: database } = await import("@/database/client");
  const { listRegionChoices } = await import("@/features/settings/queries/regions.reads");
  return { getRegionChoices: () => listRegionChoices(database) };
});

const doors = await import("@/features/marketing/studio.data");

// Far from any other file's days, so what's on them is this file's own. Mon, Jun 2, 2092, at noon.
const NOW = new Date("2092-06-02T16:00:00Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

const post = (over: Partial<PostIdea> = {}): PostIdea => ({
  kind: "POST",
  title: "Sunset",
  format: "REEL",
  channels: ["INSTAGRAM", "TIKTOK"],
  day: "2092-06-10",
  minutes: 1080,
  caption: "Golden hour.\n\n#miami",
  visual: "Wide shot of the bow.",
  boatId: null,
  boatName: null,
  imageUrl: "https://example.com/1.jpg",
  offerCode: null,
  ...over,
});
const { kind: _kind, ...supporting } = post();
const email = (over: Partial<EmailIdea> = {}): EmailIdea => ({
  kind: "EMAIL",
  title: "June on the water",
  angle: "For past guests.",
  subject: "June is open",
  previewText: "Pick a day.",
  heading: "June",
  body: "Hi {{first_name}},\n\nCome out.",
  buttonLabel: "See this boat",
  // A Wednesday.
  day: "2092-06-11",
  sms: "June days are open.",
  boatId: null,
  boatName: null,
  imageUrl: null,
  offerId: null,
  offerCode: null,
  posts: [{ ...supporting, day: "2092-06-11" }, supporting],
  ...over,
});

const marketer = () => makeStaff(["marketing"]);
const keep = (staff: StaffActor, contents: IdeaContent[], now = NOW) =>
  runUseCase(studio.keepRun, { topic: "Sunset cruises", contents }, staff, { now });
const ids = (list: readonly KeptIdea[]) => list.map((idea) => idea.id);

afterEach(async () => {
  await db
    .delete(socialPosts)
    .where(and(gte(socialPosts.day, "2092-06-01"), lte(socialPosts.day, "2092-06-30")));
  await db.delete(marketingCampaigns).where(eq(marketingCampaigns.subject, "June is open"));
});

describe("the ideas kept", () => {
  it("are a person's last five runs, and whatever was saved or used", async () => {
    const { actor, userId } = await marketer();
    const [saved, planned, neither] = await keep(actor, [post(), post(), post()]);
    await runUseCase(studio.saveIdea, { ideaId: saved.id, saved: true }, actor, { now: NOW });
    await runUseCase(studio.planIdeas, { ideaIds: [planned.id] }, actor, { now: NOW });
    const runs: KeptIdea[][] = [];
    for (let i = 1; i <= 5; i++) runs.push(await keep(actor, [post(), post()], later(i)));

    expect(ids(await listRecentIdeas(db, userId))).toEqual(runs.toReversed().flatMap(ids));
    expect(await getIdea(db, neither.id, userId)).toBeNull();
    expect(await getIdea(db, saved.id, userId)).not.toBeNull();
    expect(await getIdea(db, planned.id, userId)).toMatchObject({ post: { month: "2092-06" } });
    // Someone else's run counts for them alone.
    const { actor: other } = await marketer();
    await keep(other, [post()], later(9));
    expect(await listRecentIdeas(db, userId)).toHaveLength(10);
  });

  it("are their maker's until saved, then the team's", async () => {
    const robin = await marketer();
    const dana = await marketer();
    const [idea] = await keep(robin.actor, [post()]);
    const save = (who: StaffActor, saved: boolean) =>
      runUseCase(studio.saveIdea, { ideaId: idea.id, saved }, who, { now: NOW });

    expect(await getIdea(db, idea.id, dana.userId)).toBeNull();
    for (const act of [
      () => save(dana.actor, true),
      () => runUseCase(studio.deleteIdea, { ideaId: idea.id }, dana.actor),
      () => runUseCase(studio.planIdeas, { ideaIds: [idea.id] }, dana.actor, { now: NOW }),
      () => runUseCase(studio.createCampaignFromIdea, { ideaId: idea.id }, dana.actor),
      () =>
        runUseCase(
          studio.reviseKeptIdea,
          { ideaId: idea.id, was: idea.content, content: post() },
          dana.actor
        ),
    ]) {
      await expect(act()).rejects.toThrow(AccessDenied);
    }

    await save(robin.actor, true);
    expect(await getIdea(db, idea.id, dana.userId)).toMatchObject({ savedAt: NOW });
    expect(ids(await listSavedIdeas(db))).toContain(idea.id);
    await save(dana.actor, false);
    expect(await getIdea(db, idea.id, dana.userId)).toBeNull();
    expect(await getIdea(db, idea.id, robin.userId)).toMatchObject({ savedAt: null });
  });

  it("are revised in place, or beside one that was used or changed meanwhile", async () => {
    const { actor, userId } = await marketer();
    const [first, second] = await keep(actor, [post(), post()]);
    const read = async (ideaId: string) => (await getIdea(db, ideaId, userId))!.content;
    const revise = (ideaId: string, title: string, was: IdeaContent) =>
      runUseCase(studio.reviseKeptIdea, { ideaId, was, content: post({ title }) }, actor, {
        now: later(1),
      });
    const before = await read(second.id);
    expect(await revise(second.id, "Calmer", before)).toEqual({ ideaId: second.id });
    const beside = await revise(second.id, "Warmer", before);
    expect(await revise(first.id, "Shorter", await read(first.id))).toEqual({ ideaId: first.id });
    await runUseCase(studio.planIdeas, { ideaIds: [first.id] }, actor, { now: NOW });
    const { ideaId } = await revise(first.id, "Shorter still", await read(first.id));
    const recent = await listRecentIdeas(db, userId);
    expect(recent.map((idea) => [idea.id, idea.content.title])).toEqual([
      [ideaId, "Shorter still"],
      [first.id, "Shorter"],
      [beside.ideaId, "Warmer"],
      [second.id, "Calmer"],
    ]);
    expect(new Set(recent.map((idea) => idea.runId)).size).toBe(1);
  });

  it("leave out words that don't fit any more", async () => {
    const { actor, userId } = await marketer();
    const [idea] = await keep(actor, [post()]);
    await db
      .update(ideas)
      .set({ content: { kind: "POST", title: "Old" } })
      .where(eq(ideas.id, idea.id));
    expect(await listRecentIdeas(db, userId)).toEqual([]);
  });
});

describe("Add to calendar", () => {
  it("makes one post an idea, on a free day, however often it's pressed", async () => {
    const { actor, userId } = await marketer();
    const kept = await keep(actor, [post(), post()]);
    const plan = () => runUseCase(studio.planIdeas, { ideaIds: ids(kept) }, actor, { now: NOW });
    const both = await Promise.allSettled([plan(), plan()]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(both.find((r) => r.status === "rejected")?.reason).toBeInstanceOf(ConflictError);

    const posts = await listSocialPosts(db, { from: "2092-06-01", to: "2092-06-30" });
    expect(posts).toMatchObject([
      {
        title: "Sunset",
        day: "2092-06-10",
        minutes: 1080,
        format: "REEL",
        visual: "Wide shot of the bow.",
        caption: "Golden hour.\n\n#miami",
        campaign: null,
        publishedAt: null,
      },
      { day: "2092-06-11" },
    ]);
    expect((await listRecentIdeas(db, userId)).map((idea) => idea.post?.id)).toEqual(
      posts.map((p) => p.id)
    );
  });

  it("is undone while nobody has touched the posts", async () => {
    const { actor, userId } = await marketer();
    const kept = await keep(actor, [post(), post()]);
    const planned = async () => {
      const { posts } = await runUseCase(studio.planIdeas, { ideaIds: ids(kept) }, actor, {
        now: NOW,
      });
      return posts.map((p) => p.id);
    };
    const postIds = await planned();
    const undo = (who: StaffActor) => runUseCase(studio.undoPlan, { postIds }, who);
    const { actor: other } = await marketer();
    await expect(undo(other)).rejects.toThrow(ConflictError);
    await undo(actor);
    expect((await listRecentIdeas(db, userId)).map((idea) => idea.post)).toEqual([null, null]);

    const again = await planned();
    const { kind: _k, boatId: _b, boatName: _n, offerCode: _o, ...fields } = post();
    await runUseCase(
      saveSocialPost,
      {
        postId: again[0],
        fields: { ...fields, day: "2092-06-12", campaignId: null },
      },
      actor,
      { now: later(1) }
    );
    await expect(runUseCase(studio.undoPlan, { postIds: again }, actor)).rejects.toThrow(
      ConflictError
    );
    expect(await db.$count(socialPosts, inArray(socialPosts.id, again))).toBe(2);
  });
});

describe("Create campaign", () => {
  /** 10% off for everyone, made by an admin: Marketing sees offers but makes none. */
  async function makeOffer() {
    const { actor: admin } = await makeStaff();
    const code = unique("S").replace(/-/g, "").toUpperCase().slice(-20);
    const { offerId } = await runUseCase(
      createOffer,
      {
        name: "Test offer",
        code,
        percentBps: 1000,
        amountCents: null,
        minCharterCents: null,
        openTo: "ANYONE" as const,
        startsOn: teamToday(new Date()),
        bookBy: null,
        maxUses: null,
        showOnSite: false,
        pickedCustomerIds: [],
      },
      admin
    );
    return { admin, offerId, code };
  }

  it("makes one draft with its posts, however often it's pressed", async () => {
    const { actor, userId } = await marketer();
    const { boatId, name } = await makeBoat();
    const [idea] = await keep(actor, [email({ boatId, boatName: name })]);
    const create = () =>
      runUseCase(studio.createCampaignFromIdea, { ideaId: idea.id }, actor, { now: NOW });
    const [{ campaignId }, second] = await Promise.all([create(), create()]);
    expect(second.campaignId).toBe(campaignId);

    expect(await getCampaign(db, campaignId)).toMatchObject({
      name: "June on the water",
      status: "DRAFT",
      audience: "ALL",
      subject: "June is open",
      buttonUrl: `https://www.kosyachts.com/boats/${boatId}`,
      plannedFor: "2092-06-11",
      offerId: null,
      textBody: "",
    });
    const posts = await listSocialPosts(db, { campaignId });
    expect(posts.map((p) => p.day)).toEqual(["2092-06-10", "2092-06-12"]);
    expect(await smsOfIdeaFor(db, campaignId)).toBe("June days are open.");

    await runUseCase(deleteCampaignDraft, { campaignId }, actor);
    expect(await getIdea(db, idea.id, userId)).toMatchObject({ campaignId: null });
  });

  it("carries the offer only while it works", async () => {
    const { actor } = await marketer();
    const { admin, offerId, code } = await makeOffer();
    const content = email({ offerId, offerCode: code, buttonLabel: null });
    const [before, after] = await keep(actor, [content, content]);
    const create = async ({ id }: KeptIdea) => {
      const made = await runUseCase(studio.createCampaignFromIdea, { ideaId: id }, actor, {
        now: NOW,
      });
      return getCampaign(db, made.campaignId, NOW);
    };
    expect(await create(before)).toMatchObject({ offerId, buttonLabel: null, buttonUrl: null });
    await runUseCase(turnOffer, { offerId, on: false }, admin);
    expect(await create(after)).toMatchObject({ offerId: null, buttonLabel: "See the boats" });
  });
});

describe("what the model is told", () => {
  it("knows the days with a post, a planned draft or a schedule on them", async () => {
    const { actor } = await marketer();
    const [idea] = await keep(actor, [post()]);
    await runUseCase(studio.planIdeas, { ideaIds: [idea.id] }, actor, { now: NOW });
    const { campaignId } = await runUseCase(
      createCampaign,
      { starter: "BLANK", offerId: null, plannedFor: "2092-06-12" },
      actor,
      { now: NOW }
    );
    await db.insert(marketingCampaigns).values({
      name: "Scheduled",
      subject: "June is open",
      status: "SCHEDULED",
      // 11 PM on the 13th in Miami.
      scheduledAt: new Date("2092-06-14T03:00:00Z"),
      recipientCount: 1,
    });
    expect(await takenDays(db, "2092-06-02")).toEqual(["2092-06-10", "2092-06-12", "2092-06-13"]);
    expect(await takenDays(db, "2092-06-13")).toEqual(["2092-06-13"]);
    await runUseCase(deleteCampaignDraft, { campaignId }, actor);
  });

  it("hears how the last campaigns did, once anyone has counted", async () => {
    const sent = {
      name: "Sent",
      subject: "June is open",
      heading: "June",
      status: "SENT" as const,
      recipientCount: 200,
    };
    await db.insert(marketingCampaigns).values([
      {
        ...sent,
        sentAt: later(0),
        deliveredCount: 200,
        openedCount: 86,
        clickedCount: 16,
        bouncedCount: 0,
        complainedCount: 0,
        unsubscribedCount: 0,
        resultsAt: later(1),
      },
      { ...sent, sentAt: later(1) },
    ]);
    const [newest, older] = await lastSentCampaigns(db);
    expect(newest).toMatchObject({ day: "2092-06-02", heading: "June", results: null });
    expect(older.results).toBe("43% opened, 8% clicked");
  });
});

describe("the brand voice", () => {
  const settings = async () =>
    (await db.select().from(appSettings).where(eq(appSettings.id, 1)))[0];

  it("is the one in the code until it's saved, and again once it's emptied", async () => {
    const { actor, userId } = await marketer();
    const before = await settings();
    const save = (voice: Parameters<typeof studio.saveBrandVoice>[1]["voice"]) =>
      runUseCase(studio.saveBrandVoice, { voice }, actor);
    const calm = { voice: "Calm", avoid: "Hype", samples: ["One anchor."], hashtags: ["kos"] };
    try {
      await save(calm);
      expect(await getBrandVoice(db)).toEqual({ voice: calm, saved: true });
      // Settings shows it as when the business rules last changed.
      expect((await settings()).updatedAt).toEqual(before.updatedAt);
      await save({ voice: "", avoid: "", samples: [], hashtags: [] });
      expect(await getBrandVoice(db)).toEqual({ voice: DEFAULT_VOICE, saved: false });
    } finally {
      await db
        .update(appSettings)
        .set({ brandVoice: before.brandVoice })
        .where(eq(appSettings.id, 1));
    }
    const logged = await db
      .select()
      .from(events)
      .where(
        and(eq(events.type, EVENT_TYPES.BRAND_VOICE_CHANGED), eq(events.subjectUserId, userId))
      );
    expect(logged).toHaveLength(2);
  });
});

describe("Generate ideas", () => {
  it("keeps the run and its use, checked against what's on record", async () => {
    const { userId } = await marketer();
    const { boatId, name } = await makeBoat();
    m.user = sessionOf(userId, ["marketing"]);
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    m.askClaude.mockImplementation(async ({ prompt, onUse }) => {
      expect(prompt).toContain(name);
      onUse({ model: "test", inputTokens: 10, outputTokens: 5, cachedTokens: 0 });
      const { boatId: _b, boatName: _n, imageUrl: _i, kind: _k, ...words } = post();
      const caption = "From $1 on this boat.";
      return {
        ok: true,
        value: { ideas: [{ ...words, day: null, caption, hashtags: ["miami"], boat: "B1" }] },
      };
    });
    const result = await doors.runStudio({ kind: "POST", boatId, channels: ["INSTAGRAM"] });
    vi.unstubAllEnvs();
    if (!result.ok) throw new Error(result.message);
    expect(result.run).toMatchObject({
      topic: name,
      ideas: [
        {
          content: { boatId, boatName: name, caption: "From $1 on this boat.\n\n#miami" },
          warnings: ["Check the price: $1 isn't on record."],
        },
      ],
    });
    expect((await doors.getStudioPage()).recent).toEqual([result.run]);
    expect(await db.select().from(aiUses).where(eq(aiUses.userId, userId))).toMatchObject([
      { feature: "STUDIO", outcome: "OK", inputTokens: 10, outputTokens: 5 },
    ]);
  });
});
