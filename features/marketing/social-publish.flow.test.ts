import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { StoredPost } from "./marketing.types";
import type { SharedPost, SchedulePostInput, ShareRow } from "./social-shares.types";

/**
 * Publishing through Buffer against a fake Buffer (fetch) and rows kept in memory: the flows and
 * the use cases are the real ones. What matters is what's asked of Buffer, and how often.
 */
const m = vi.hoisted(() => ({
  post: null as unknown,
  rows: [] as unknown[],
}));
const thePost = () => m.post as SharedPost;
const rows = () => m.rows as ShareRow[];
const rowOf = (channel: string) => rows().find((r) => r.channel === channel);

vi.mock("@/database/client", () => ({ db: {} }));
// One at a time, as holding the post makes them (test/db/social-shares.test.ts checks that it does).
vi.mock("@/shared/lib/use-case", () => {
  let last: Promise<unknown> = Promise.resolve();
  return {
    runUseCase: (uc: (ctx: object, input: unknown) => unknown, input: unknown, actor: unknown) => {
      const run = () => uc({ tx: {}, actor, now: new Date(), after: () => {} }, input);
      const mine = last.then(run, run);
      last = mine;
      return mine;
    },
  };
});
vi.mock("./queries/social-posts.writes", () => ({
  updateSocialPost: async (_: unknown, __: string, patch: object) => {
    m.post = { ...thePost(), ...patch };
    return true;
  },
}));
vi.mock("./queries/social-shares.reads", () => ({
  listShares: async () => structuredClone(m.rows),
  openShares: async () => structuredClone(rows().filter((r) => r.status !== "PUBLISHED")),
  takenBufferPosts: async (_: unknown, ids: string[]) =>
    new Set(
      rows().flatMap((r) =>
        r.bufferPostId && ids.includes(r.bufferPostId) ? [r.bufferPostId] : []
      )
    ),
}));
vi.mock("./queries/social-shares.writes", () => ({
  lockPost: async () => m.post,
  insertShare: async (_: unknown, row: object) => {
    const id = `share-${m.rows.length + 1}`;
    m.rows.push({ ...row, id, caption: thePost().caption });
    return id;
  },
  updateShare: async (_: unknown, id: string, patch: object) => {
    Object.assign(rows().find((r) => r.id === id) ?? {}, patch);
  },
  freeBufferPost: async () => {},
}));

const { bufferReady, checkPostFlow, followBufferPostsFlow, schedulePostFlow, withBuffer } =
  await import("./social-publish.flow");

const NOW = new Date("2026-12-24T17:00:00Z");
const DUE = new Date("2026-12-30T23:00:00Z");
const DANA: StaffActor = { kind: "STAFF", userId: "u1", roles: ["marketing"] };

const INPUT: SchedulePostInput = {
  postId: "p1",
  reviewed: {
    day: "2026-12-30",
    minutes: 18 * 60,
    caption: "Golden hour",
    imageUrl: "https://ik.imagekit.io/example/bow.jpg",
  },
  accounts: [
    { channel: "INSTAGRAM", bufferChannelId: "ig-1" },
    { channel: "FACEBOOK", bufferChannelId: "fb-1" },
  ],
};

/** Buffer: its accounts, the posts it has, and how it answers a new one. */
interface FakePost {
  id: string;
  channelId: string;
  text: string;
  status: string;
  dueAt: string | null;
}
const channel = (id: string, service: string, over = {}) => ({
  id,
  service,
  name: id,
  isDisconnected: false,
  isLocked: false,
  isQueuePaused: false,
  ...over,
});
let channels = [channel("ig-1", "instagram"), channel("fb-1", "facebook")];
let posts: FakePost[] = [];
let calls: string[] = [];
let created: { channelId: string; text: string; dueAt: string }[] = [];
/** What a create does by account: "lose" makes the post and drops the answer. */
let answers: Record<string, "lose" | "drop" | "refuse"> = {};
let uploads: "ready" | "fail" = "ready";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

async function fakeBuffer(url: string | URL | Request, init?: RequestInit): Promise<Response> {
  const body = JSON.parse(String(init?.body)) as {
    query: string;
    variables: { input: Record<string, never> };
  };
  if (String(url).includes("uploads.")) {
    calls.push("upload");
    return uploads === "ready" ? json({ id: "asset-1", status: "ready" }) : json({}, 502);
  }
  const call = /^\s*(?:query|mutation) (\w+)/.exec(body.query)?.[1] ?? "?";
  calls.push(call);
  const { input } = body.variables;
  if (call === "Channels") return json({ data: { channels } });
  if (call === "Posts") {
    return json({
      data: { posts: { edges: posts.map((node) => ({ node })), pageInfo: { hasNextPage: false } } },
    });
  }
  if (call === "Post") {
    const post = posts.find((p) => p.id === input.id);
    return post
      ? json({ data: { post } })
      : json({ data: null, errors: [{ extensions: { code: "NOT_FOUND" } }] });
  }
  if (call !== "CreatePost") throw new Error(`Buffer wasn't meant to get ${call}`);
  const { channelId, text, dueAt } = input;
  created.push({ channelId, text, dueAt });
  if (answers[channelId] === "drop") throw new TypeError("fetch failed");
  if (answers[channelId] === "refuse") {
    return json({ data: { createPost: { __typename: "InvalidInputError", message: "Too long" } } });
  }
  const post = { id: `post-${channelId}`, channelId, text, status: "scheduled", dueAt };
  posts.push(post);
  if (answers[channelId] === "lose") throw new TypeError("fetch failed");
  return json({ data: { createPost: { __typename: "PostActionSuccess", post } } });
}

const row = (over: Partial<ShareRow> = {}): ShareRow => ({
  id: "share-1",
  postId: "p1",
  channel: "INSTAGRAM",
  bufferChannelId: "ig-1",
  status: "SCHEDULED",
  dueAt: DUE,
  bufferPostId: "post-ig-1",
  error: null,
  caption: "Golden hour",
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});
const later = (minutes: number) => vi.setSystemTime(new Date(Date.now() + minutes * 60_000));

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("BUFFER_API_KEY", "test-key");
  vi.stubEnv("BUFFER_ORGANIZATION_ID", "org-1");
  vi.stubGlobal("fetch", vi.fn(fakeBuffer));
  vi.spyOn(console, "error").mockImplementation(() => {});
  m.post = {
    ...INPUT.reviewed,
    channels: ["INSTAGRAM", "FACEBOOK"],
    format: "PHOTO",
    publishedAt: null,
  } satisfies SharedPost;
  m.rows = [];
  channels = [channel("ig-1", "instagram"), channel("fb-1", "facebook")];
  posts = [];
  calls = [];
  created = [];
  answers = {};
  uploads = "ready";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("without Buffer", () => {
  it.each([
    ["no key", "BUFFER_API_KEY", ""],
    ["a preview", "VERCEL_ENV", "preview"],
    ["a laptop", "VERCEL_ENV", ""],
  ])("asks nothing of it with %s", async (_, name, value) => {
    vi.stubEnv(name, value);
    m.rows = [row()];
    expect(bufferReady()).toBe(false);
    await expect(schedulePostFlow(INPUT, DANA)).rejects.toThrow("Buffer isn't connected.");
    await expect(checkPostFlow({ postId: "p1" }, DANA)).rejects.toThrow("Buffer isn't connected.");
    expect(await followBufferPostsFlow(NOW)).toEqual({
      ok: true,
      counts: { checked: 0, updated: 0, failed: 0 },
    });
    expect(calls).toEqual([]);
  });
});

describe("withBuffer", () => {
  const stored = (id: string): StoredPost => ({
    ...INPUT.reviewed,
    id,
    title: "Sunset photo",
    channels: ["INSTAGRAM"],
    format: "PHOTO",
    visual: "",
    campaign: null,
    publishedAt: null,
  });

  it("gives each post its own shares, and why it's held", async () => {
    m.rows = [row({ status: "SENDING", updatedAt: new Date(NOW.getTime() - 11 * 60_000) })];
    const [held, free] = await withBuffer([stored("p1"), stored("p2")]);
    expect(held.buffer).toEqual({
      shares: [
        {
          id: "share-1",
          postId: "p1",
          channel: "INSTAGRAM",
          status: "UNKNOWN",
          dueAt: DUE,
          error: null,
        },
      ],
      hold: "This post may be in Buffer. Check its status first.",
    });
    expect(free.buffer).toEqual({ shares: [], hold: null });
  });

  it("says nothing of Buffer until it's connected", async () => {
    vi.stubEnv("BUFFER_API_KEY", "");
    m.rows = [row()];
    expect((await withBuffer([stored("p1")]))[0].buffer).toBeNull();
  });
});

describe("schedulePostFlow", () => {
  it("sends one post an account, with one upload", async () => {
    await schedulePostFlow(INPUT, DANA);
    expect(calls).toEqual(["Channels", "upload", "CreatePost", "CreatePost"]);
    expect(created).toEqual([
      { channelId: "ig-1", text: "Golden hour", dueAt: DUE.toISOString() },
      { channelId: "fb-1", text: "Golden hour", dueAt: DUE.toISOString() },
    ]);
    expect(rowOf("INSTAGRAM")).toMatchObject({ status: "SCHEDULED", bufferPostId: "post-ig-1" });
    expect(rowOf("FACEBOOK")).toMatchObject({ status: "SCHEDULED", bufferPostId: "post-fb-1" });
  });

  it("sends nothing on a second press, during the first one or after", async () => {
    const presses = await Promise.allSettled([
      schedulePostFlow(INPUT, DANA),
      schedulePostFlow(INPUT, DANA),
    ]);
    expect(presses.map((p) => p.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expect(schedulePostFlow(INPUT, DANA)).rejects.toThrow("already in Buffer");
    expect(created).toHaveLength(2);
  });

  it("refuses an account that changed, before anything is claimed", async () => {
    channels = [channel("ig-2", "instagram"), channel("fb-1", "facebook")];
    await expect(schedulePostFlow(INPUT, DANA)).rejects.toThrow("Instagram account changed");
    channels = [
      channel("ig-1", "instagram", { isDisconnected: true }),
      channel("fb-1", "facebook"),
    ];
    await expect(schedulePostFlow(INPUT, DANA)).rejects.toThrow("Reconnect Instagram in Buffer.");
    expect(m.rows).toEqual([]);
    expect(created).toEqual([]);
  });

  it("refuses a channel no account was picked for", async () => {
    const accounts = INPUT.accounts.slice(0, 1);
    await expect(schedulePostFlow({ ...INPUT, accounts }, DANA)).rejects.toThrow(
      "Select the Facebook account."
    );
    expect(created).toEqual([]);
  });

  it("refuses a post that changed since it was reviewed", async () => {
    const reviewed = { ...INPUT.reviewed, caption: "Something else" };
    await expect(schedulePostFlow({ ...INPUT, reviewed }, DANA)).rejects.toThrow(
      "This post changed. Review it again."
    );
    expect(m.rows).toEqual([]);
  });

  it("posts nothing when the image doesn't arrive, and can be sent again", async () => {
    uploads = "fail";
    await schedulePostFlow(INPUT, DANA);
    expect(rows().map((r) => r.status)).toEqual(["FAILED", "FAILED"]);
    expect(created).toEqual([]);

    uploads = "ready";
    await schedulePostFlow(INPUT, DANA);
    expect(created).toHaveLength(2);
    expect(m.rows).toHaveLength(2);
  });

  it("sends only the channel Buffer refused again", async () => {
    answers = { "fb-1": "refuse" };
    await schedulePostFlow(INPUT, DANA);
    expect(rowOf("FACEBOOK")).toMatchObject({ status: "FAILED", error: "Too long" });

    answers = {};
    await schedulePostFlow({ ...INPUT, accounts: INPUT.accounts.slice(1) }, DANA);
    expect(created.map((c) => c.channelId)).toEqual(["ig-1", "fb-1", "fb-1"]);
    expect(rowOf("FACEBOOK")).toMatchObject({ status: "SCHEDULED", error: null });
  });

  it("finds a post whose answer was lost instead of sending it again", async () => {
    answers = { "ig-1": "lose" };
    await schedulePostFlow(INPUT, DANA);
    expect(rowOf("INSTAGRAM")).toMatchObject({ status: "UNKNOWN", bufferPostId: null });

    answers = {};
    await expect(schedulePostFlow(INPUT, DANA)).rejects.toThrow("already in Buffer");
    expect(rowOf("INSTAGRAM")).toMatchObject({ status: "SCHEDULED", bufferPostId: "post-ig-1" });
    expect(created).toHaveLength(2);
  });

  it("sends a lost one again only once Buffer's list can't have it any more", async () => {
    const accounts = INPUT.accounts.slice(0, 1);
    answers = { "ig-1": "drop" };
    await schedulePostFlow(INPUT, DANA);

    answers = {};
    later(9);
    await expect(schedulePostFlow({ ...INPUT, accounts }, DANA)).rejects.toThrow();
    expect(created).toHaveLength(2);

    later(1);
    await schedulePostFlow({ ...INPUT, accounts }, DANA);
    expect(created.map((c) => c.channelId)).toEqual(["ig-1", "fb-1", "ig-1"]);
    expect(rowOf("INSTAGRAM")?.status).toBe("SCHEDULED");
  });

  it("doesn't resend one that was published from Buffer after it failed there", async () => {
    m.rows = [row({ status: "FAILED", error: "Token expired" })];
    posts = [
      { id: "post-ig-1", channelId: "ig-1", text: "", status: "sent", dueAt: DUE.toISOString() },
    ];
    await expect(schedulePostFlow(INPUT, DANA)).rejects.toThrow("This post changed.");
    expect(rowOf("INSTAGRAM")?.status).toBe("PUBLISHED");
    expect(created).toEqual([]);
  });

  it("is for Marketing", async () => {
    const sam: StaffActor = { kind: "STAFF", userId: "u2", roles: ["finance"] };
    await expect(schedulePostFlow(INPUT, sam)).rejects.toThrow(AccessDenied);
    expect(calls).toEqual([]);
  });
});

describe("followBufferPostsFlow", () => {
  const seen = (over: Partial<FakePost> = {}): FakePost => ({
    id: "post-ig-1",
    channelId: "ig-1",
    text: "Golden hour",
    status: "scheduled",
    dueAt: DUE.toISOString(),
    ...over,
  });

  it("follows a new time, a failure and a deletion, and sends nothing", async () => {
    m.rows = [
      row(),
      row({ id: "share-2", channel: "FACEBOOK", bufferPostId: "post-fb-1" }),
      row({ id: "share-3", channel: "TIKTOK", bufferPostId: "post-tt-1" }),
    ];
    const moved = new Date("2027-01-02T23:00:00Z");
    posts = [
      seen({ dueAt: moved.toISOString() }),
      seen({ id: "post-fb-1", channelId: "fb-1", status: "error" }),
    ];
    expect(await followBufferPostsFlow(NOW)).toEqual({
      ok: true,
      counts: { checked: 3, updated: 3, failed: 0 },
    });
    expect(rowOf("INSTAGRAM")).toMatchObject({ status: "SCHEDULED", dueAt: moved });
    expect(rowOf("FACEBOOK")).toMatchObject({ status: "FAILED", bufferPostId: "post-fb-1" });
    expect(rowOf("TIKTOK")).toMatchObject({
      status: "FAILED",
      bufferPostId: null,
      error: "Deleted in Buffer.",
    });
    // One list, and the one that isn't in it.
    expect(calls).toEqual(["Posts", "Post"]);
    expect(thePost().publishedAt).toBeNull();
  });

  it("marks the post published once every channel is", async () => {
    m.rows = [row(), row({ id: "share-2", channel: "FACEBOOK", bufferPostId: "post-fb-1" })];
    posts = [seen({ status: "sent" }), seen({ id: "post-fb-1", channelId: "fb-1" })];
    await followBufferPostsFlow(NOW);
    expect(thePost().publishedAt).toBeNull();
    posts[1].status = "sent";
    await followBufferPostsFlow(NOW);
    expect(thePost().publishedAt).toEqual(NOW);
  });

  it("moves the post to its new time, once no channel is left at the old one", async () => {
    m.rows = [row(), row({ id: "share-2", channel: "FACEBOOK", bufferPostId: "post-fb-1" })];
    posts = [
      seen({ dueAt: "2027-01-05T15:07:00Z" }), // 10:07 AM in Florida
      seen({ id: "post-fb-1", channelId: "fb-1" }),
    ];
    await followBufferPostsFlow(NOW);
    expect(thePost()).toMatchObject({ day: "2026-12-30", minutes: 18 * 60 });
    posts[1].dueAt = "2027-01-06T15:00:00Z";
    await followBufferPostsFlow(NOW);
    expect(thePost()).toMatchObject({ day: "2027-01-05", minutes: 10 * 60 + 7, publishedAt: null });
  });

  it("leaves a day someone picked since, unless Buffer has a new time", async () => {
    const past = new Date("2026-12-20T23:00:00Z");
    m.rows = [row({ dueAt: past })];
    posts = [seen({ status: "needs_approval", dueAt: past.toISOString() })];
    await followBufferPostsFlow(NOW);
    expect(rowOf("INSTAGRAM")?.status).toBe("NEEDS_APPROVAL");
    expect(thePost()).toMatchObject({ day: "2026-12-30", minutes: 18 * 60 });
  });

  it("settles one whose sending was cut off", async () => {
    m.rows = [row({ status: "SENDING", bufferPostId: null })];
    await followBufferPostsFlow(NOW);
    expect(calls).toEqual([]);

    later(10);
    expect((await followBufferPostsFlow(new Date())).counts).toMatchObject({ updated: 1 });
    expect(rowOf("INSTAGRAM")).toMatchObject({
      status: "FAILED",
      error: "Buffer didn't receive this post.",
    });
  });

  it("changes nothing while Buffer doesn't answer", async () => {
    m.rows = [row()];
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const result = await followBufferPostsFlow(NOW);
    expect(result).toMatchObject({ ok: false, counts: { checked: 1, updated: 0 } });
    expect(rowOf("INSTAGRAM")).toEqual(row());
  });
});
