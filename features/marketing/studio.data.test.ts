import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MarketingBoat } from "@/features/boats/boat.types";
import type { RegionChoice } from "@/features/settings/settings.types";
import { rolesCan, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import { DEFAULT_VOICE } from "./domain/brand";
import type { EmailIdea, PostIdea } from "./studio.validation";

/** Idea Studio's doors: who may use them, what is refused before the model is asked, and what comes back. */
const m = vi.hoisted(() => ({
  user: { id: "robin", roles: ["marketing"], isStaff: true } as Record<string, unknown> | null,
  ready: true,
  smsConnected: true,
  boats: [] as unknown[],
  regions: [] as unknown[],
  offers: [] as unknown[],
  posts: [] as unknown[],
  idea: null as unknown,
  recent: [] as unknown[],
  startAiUse: vi.fn(),
  finish: vi.fn(),
  generate: vi.fn(),
  revise: vi.fn(),
  caption: vi.fn(),
  runUseCase: vi.fn(),
  campaign: null as unknown,
}));

vi.mock("@/database/client", () => ({ db: { name: "db" } }));
vi.mock("@/shared/lib/use-case", () => ({ runUseCase: m.runUseCase }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({
  assertCan: async (request: PermissionRequest) => {
    if (!m.user) throw new AccessDenied("Sign in.", 401);
    if (!rolesCan(m.user.roles as Role[], request)) throw new AccessDenied();
    return m.user;
  },
}));
vi.mock("@/shared/lib/ai/model", () => ({ aiReady: () => m.ready }));
vi.mock("@/features/ai/ai-use.data", () => ({ startAiUse: m.startAiUse }));
vi.mock("@/features/boats/boat.data", () => ({ getBoatsForMarketing: async () => m.boats }));
vi.mock("@/features/settings/regions.data", () => ({ getRegionChoices: async () => m.regions }));
vi.mock("@/features/offers/queries/offers.reads", () => ({ listOffers: async () => m.offers }));
vi.mock("./campaign-texts.flow", () => ({ offerTextsAvailable: () => m.smsConnected }));
vi.mock("./studio.flow", () => ({
  generateIdeasFlow: m.generate,
  reviseIdeaFlow: m.revise,
  writeCaptionFlow: m.caption,
}));
vi.mock("./use-cases/studio", () => ({ planIdeas: "planIdeas", undoPlan: "undoPlan" }));
vi.mock("./queries/campaigns.reads", () => ({ getCampaign: async () => m.campaign }));
vi.mock("./queries/social-posts.reads", () => ({ listSocialPosts: async () => m.posts }));
vi.mock("./queries/studio.reads", () => ({
  daysOfRun: async () => ["2027-01-06"],
  getBrandVoice: async () => ({ voice: DEFAULT_VOICE, saved: false }),
  getIdea: async () => m.idea,
  lastSentCampaigns: async () => [
    {
      day: "2026-12-01",
      subject: "Winter",
      heading: "",
      body: "word ".repeat(200),
      imageUrl: "https://example.com/1.jpg",
      offerCode: null,
      results: null,
    },
  ],
  listRecentIdeas: async () => m.recent,
  listSavedIdeas: async () => [],
  smsOfIdeaFor: async () => "January days are open.",
  takenDays: async () => ["2027-01-05"],
}));

const doors = await import("./studio.data");

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const boat = (n: number): MarketingBoat => ({
  id: uuid(n),
  name: `Boat ${n}`,
  category: "YACHT",
  make: null,
  model: null,
  lengthFt: 55,
  capacity: 12,
  location: null,
  regionId: "miami",
  from: null,
  features: [],
  description: null,
  imageUrl: `https://example.com/${n}.jpg`,
  gallery: [`https://example.com/${n}.jpg`, `https://example.com/${n}b.jpg`],
  listedAt: new Date("2026-01-01T17:00:00Z"),
});
const region = (id: string, name: string): RegionChoice => ({
  id,
  name,
  timezone: "America/New_York",
  isActive: true,
  seasonFrom: null,
  seasonTo: null,
});
const offer = (n: number, over: object = {}) => ({
  id: uuid(n),
  code: `CODE${n}`,
  percentBps: 1000,
  amountCents: null,
  minCharterCents: null,
  openTo: "ANYONE",
  startsAt: new Date("2026-12-01T05:00:00Z"),
  endsAt: null,
  status: "LIVE",
  booked: 2,
  ...over,
});
const post: PostIdea = {
  kind: "POST",
  title: "Sunset",
  format: "REEL",
  channels: ["INSTAGRAM"],
  day: null,
  minutes: null,
  caption: "An all-in price.",
  visual: "",
  boatId: null,
  boatName: null,
  imageUrl: null,
  offerCode: null,
};
const kept = (n: number, runId = "run-1", content: PostIdea | EmailIdea = post) => ({
  id: uuid(n),
  runId,
  topic: "Sunset",
  content,
  savedAt: null,
  createdAt: new Date("2026-12-24T17:00:00Z"),
  campaignId: null,
  post: null,
});
const BRIEF = { kind: "POST", channels: ["INSTAGRAM"] };

let person = 0;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-12-24T17:00:00Z") });
  // Someone else each time, so no test uses up another's five a minute.
  m.user = { id: `robin-${person++}`, roles: ["marketing"], isStaff: true };
  m.ready = true;
  m.smsConnected = true;
  m.boats = [boat(1), boat(2)];
  m.regions = [region("miami", "Miami"), region("hamptons", "Hamptons")];
  m.offers = [offer(10), offer(11, { openTo: "PICKED" }), offer(12, { status: "ENDED" })];
  m.posts = [];
  m.idea = kept(20);
  m.recent = [];
  m.campaign = null;
  m.startAiUse.mockResolvedValue({ finish: m.finish });
  m.generate.mockResolvedValue({ ok: true, value: [kept(20), kept(21)] });
  m.revise.mockResolvedValue({ ok: true, value: { ideaId: uuid(20) } });
  m.caption.mockResolvedValue({ ok: true, value: "Golden hour." });
});

describe("who may use Idea Studio", () => {
  it("is refused without marketing:send, on every door", async () => {
    const ids = [uuid(1)];
    const all = [
      () => doors.getStudioPage(),
      () => doors.runStudio(BRIEF),
      () => doors.reviseIdea({ ideaId: uuid(1), changes: "Shorter" }),
      () => doors.writeCaption({ channels: ["INSTAGRAM"] }),
      () => doors.saveIdea({ ideaId: uuid(1), saved: true }),
      () => doors.deleteIdea(uuid(1)),
      () => doors.planIdeas({ ideaIds: ids }),
      () => doors.undoPlan({ postIds: ids }),
      () => doors.createCampaignFromIdea(uuid(1)),
      () => doors.getIdeaSms(uuid(1)),
      () => doors.saveBrandVoice({ voice: "Calm" }),
    ];
    for (const user of [null, { id: "sam", roles: ["finance"], isStaff: true }]) {
      m.user = user;
      for (const door of all) await expect(door()).rejects.toThrow(AccessDenied);
    }
    expect(m.startAiUse).not.toHaveBeenCalled();
    expect(m.runUseCase).not.toHaveBeenCalled();
  });
});

describe("runStudio", () => {
  it("gives the run with what to check in each idea", async () => {
    const result = await doors.runStudio({ ...BRIEF, boatId: uuid(2), offerId: uuid(10) });
    expect(result).toMatchObject({
      ok: true,
      run: {
        runId: "run-1",
        topic: "Sunset",
        ideas: [{ id: uuid(20), warnings: ['Remove "all-in".'] }, { id: uuid(21) }],
      },
    });
    expect(m.startAiUse).toHaveBeenCalledExactlyOnceWith({ feature: "STUDIO", userId: m.user!.id });
    const [{ facts, finish }, actor] = m.generate.mock.calls[0];
    expect(facts.boats.map((b: MarketingBoat) => b.name)).toEqual(["Boat 2"]);
    expect(facts.offers).toEqual([
      {
        id: uuid(10),
        code: "CODE10",
        gives: "10% off the charter",
        openTo: "ANYONE",
        startsAt: new Date("2026-12-01T05:00:00Z"),
        endsAt: null,
        booked: 2,
      },
    ]);
    expect(facts.campaigns[0].body.length).toBeLessThanOrEqual(400);
    expect(facts.campaigns[0]).not.toHaveProperty("imageUrl");
    expect(facts.takenDays).toEqual(["2027-01-05"]);
    // Only where there are boats.
    expect(facts.regions).toEqual([region("miami", "Miami")]);
    expect(finish).toBe(m.finish);
    expect(actor).toMatchObject({ kind: "STAFF", userId: m.user!.id });
  });

  it("refuses a boat, an offer or a date that's gone, before anything is counted", async () => {
    const cases = [
      ["boatId", uuid(3)],
      ["offerId", uuid(12)],
      ["offerId", uuid(11)],
      ["keyDate", "independence-day-2026"],
    ];
    for (const [field, gone] of cases) {
      expect(await doors.runStudio({ ...BRIEF, [field]: gone })).toMatchObject({
        ok: false,
        fieldErrors: { [field]: [expect.stringContaining("Select another.")] },
      });
    }
    expect(m.startAiUse).not.toHaveBeenCalled();
  });

  it("takes a boat in any region the list has, or none it has", async () => {
    m.boats = [
      { ...boat(1), regionId: "hamptons" },
      { ...boat(2), regionId: "atlantis" },
    ];
    expect(await doors.runStudio(BRIEF)).toMatchObject({ ok: true });
    const [{ facts }] = m.generate.mock.calls[0];
    expect(facts.boats.map((b: MarketingBoat) => b.name)).toEqual(["Boat 1"]);
    expect(facts.regions).toEqual([region("hamptons", "Hamptons")]);
  });

  it("says what's wrong with the brief under its field", async () => {
    expect(await doors.runStudio({ kind: "POST", channels: [] })).toMatchObject({
      ok: false,
      fieldErrors: { channels: ["Select at least one channel."] },
    });
  });

  it("answers in words without a key, at the day's limit, and when the model fails", async () => {
    m.startAiUse.mockResolvedValueOnce(null);
    expect(await doors.runStudio(BRIEF)).toEqual({
      ok: false,
      message: "Today's limit has been reached. It resets at midnight ET.",
    });
    expect(m.generate).not.toHaveBeenCalled();
    m.generate.mockResolvedValueOnce({ ok: false, outcome: "BUSY" });
    expect(await doors.runStudio(BRIEF)).toEqual({
      ok: false,
      message: "Idea Studio is busy. Try again in a few minutes.",
    });
    m.ready = false;
    expect(await doors.runStudio(BRIEF)).toEqual({
      ok: false,
      message: "Idea Studio isn't set up yet.",
    });
  });

  it("takes five requests a minute from one person, of any kind", async () => {
    for (let i = 0; i < 4; i++) await doors.runStudio(BRIEF);
    await doors.writeCaption({ channels: ["INSTAGRAM"] });
    expect(await doors.runStudio(BRIEF)).toEqual({
      ok: false,
      message: "Too many requests. Try again in a minute.",
    });
    expect(m.startAiUse).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(60_001);
    expect(await doors.runStudio(BRIEF)).toMatchObject({ ok: true });
  });

  it("lets a failure of ours through, so it's logged", async () => {
    m.generate.mockRejectedValue(new Error("no database"));
    await expect(doors.runStudio(BRIEF)).rejects.toThrow("no database");
  });
});

describe("reviseIdea", () => {
  it("keeps the idea's boat in the facts, and off its run's other days", async () => {
    m.boats = [boat(1), { ...boat(2), imageUrl: null }];
    m.idea = kept(20, "run-1", { ...post, boatId: uuid(2) });
    const result = await doors.reviseIdea({ ideaId: uuid(20), changes: "Shorter" });
    expect(result).toMatchObject({ ok: true, idea: { id: uuid(20) } });
    const [{ facts, changes }] = m.revise.mock.calls[0];
    expect(facts.boats.map((b: MarketingBoat) => b.name)).toEqual(["Boat 2", "Boat 1"]);
    expect(facts.takenDays).toEqual(["2027-01-05", "2027-01-06"]);
    expect(changes).toBe("Shorter");
  });

  it("answers in words when the idea is gone, or isn't theirs", async () => {
    m.idea = null;
    expect(await doors.reviseIdea({ ideaId: uuid(20), changes: "Shorter" })).toEqual({
      ok: false,
      message: "Idea not found.",
    });
    expect(m.startAiUse).not.toHaveBeenCalled();
  });
});

describe("writeCaption", () => {
  it("is told of the campaign's words, and its offer only while it works", async () => {
    m.campaign = {
      id: uuid(30),
      subject: "January",
      heading: "",
      body: "Hi",
      textBody: "Private",
      offer: { code: "OVER", gives: "10% off", endsAt: null, openTo: "ANYONE", status: "ENDED" },
    };
    const input = { channels: ["INSTAGRAM"], campaignId: uuid(30), caption: "So far" };
    expect(await doors.writeCaption(input)).toEqual({
      ok: true,
      caption: "Golden hour.",
      warnings: [],
    });
    const [{ facts, post: asked }] = m.caption.mock.calls[0];
    expect(facts.campaign).toEqual({ subject: "January", heading: "", body: "Hi", offer: null });
    expect(asked.caption).toBe("So far");
    expect(facts.boat).toBeNull();
  });

  it("is told of the boat in the photo, and says what to check against it", async () => {
    m.boats = [
      { ...boat(1), from: { cents: 125_000, lasts: "4 hours" } },
      { ...boat(2), from: { cents: 240_000, lasts: "4 hours" } },
    ];
    m.offers = [offer(10, { startsAt: new Date("2027-01-10T05:00:00Z") })];
    m.caption.mockResolvedValue({ ok: true, value: "All-in, from $1,250. Code CODE10." });
    const result = await doors.writeCaption({
      channels: ["INSTAGRAM"],
      day: "2027-01-05",
      imageUrl: "https://example.com/2b.jpg",
    });
    expect(m.caption.mock.calls[0][0].facts.boat.name).toBe("Boat 2");
    expect(result).toEqual({
      ok: true,
      caption: "All-in, from $1,250. Code CODE10.",
      warnings: [
        "CODE10 starts on Jan 10, after this date.",
        "Check the price: $1,250 isn't on record.",
        'Remove "All-in".',
      ],
    });
  });
});

describe("getStudioPage", () => {
  it("groups the runs, and keeps an SMS nobody can send out of what to check", async () => {
    const email = { kind: "EMAIL", title: "x", posts: [], sms: "Wine", offerCode: null } as unknown;
    const words = { subject: "", previewText: "", heading: "", body: "", buttonLabel: null };
    const idea = { ...(email as EmailIdea), ...words, boatId: null };
    m.recent = [kept(1, "run-2", idea), kept(2, "run-1"), kept(3, "run-1")];
    const runs = async () => (await doors.getStudioPage()).recent;
    expect((await runs()).map((run) => run.ideas.length)).toEqual([1, 2]);
    expect((await runs())[0].ideas[0].warnings).toHaveLength(1);
    m.smsConnected = false;
    expect((await runs())[0].ideas[0].warnings).toEqual([]);
  });

  it("says when a scheduled offer starts", async () => {
    m.offers = [offer(10, { status: "COMING_UP", startsAt: new Date("2027-03-01T05:00:00Z") })];
    expect((await doors.getStudioPage()).offers[0].gives).toBe("10% off the charter, starts Mar 1");
  });
});

describe("the quick writes", () => {
  it("passes on a plan, and gives its refusal back", async () => {
    m.runUseCase.mockRejectedValue(new ConflictError("Already there."));
    await expect(doors.planIdeas({ ideaIds: [uuid(1)] })).rejects.toThrow("Already there.");
    await expect(doors.planIdeas({ ideaIds: [] })).rejects.toThrow();
    expect(m.runUseCase).toHaveBeenCalledExactlyOnceWith(
      "planIdeas",
      { ideaIds: [uuid(1)] },
      expect.objectContaining({ userId: m.user!.id })
    );
  });

  it("reads no idea for an address that isn't a campaign's", async () => {
    expect(await doors.getIdeaSms("new")).toBeNull();
    expect(await doors.getIdeaSms(uuid(30))).toBe("January days are open.");
  });

  it("lists each boat's photos once, its main one first", async () => {
    m.boats = [boat(1), { ...boat(2), imageUrl: null, gallery: [] }];
    expect(await doors.getFleetPhotos()).toEqual([
      {
        boatId: uuid(1),
        name: "Boat 1",
        photos: ["https://example.com/1.jpg", "https://example.com/1b.jpg"],
      },
    ]);
  });
});
