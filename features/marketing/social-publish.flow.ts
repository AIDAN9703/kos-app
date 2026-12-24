import { db } from "@/database/client";
import type { JobResult } from "@/features/jobs/job.types";
import { SOCIAL_CHANNELS } from "@/shared/domain/values";
import { requireActorCan, systemActor, type Actor, type StaffActor } from "@/shared/lib/auth/actor";
import { UserFacingError } from "@/shared/lib/errors";
import {
  bufferIsSetUp,
  BufferError,
  createPost,
  getChannels,
  getPost,
  listPosts,
  uploadImage,
  type BufferPost,
} from "@/shared/lib/services/buffer.client";
import { runUseCase } from "@/shared/lib/use-case";
import {
  accountProblem,
  BUFFER_SERVICE,
  failedOutcome,
  findLost,
  goneWords,
  holdProblem,
  imageForBuffer,
  isOpen,
  madeBetween,
  NOT_IN_BUFFER,
  outcomeOf,
  SENDING_MS,
  shownShare,
  statusNow,
  unknownOutcome,
  type ShareOutcome,
} from "./domain/social-shares";
import { marketingIsProduction } from "./marketing.config";
import type { SocialPost, StoredPost } from "./marketing.types";
import { listShares, openShares, takenBufferPosts } from "./queries/social-shares.reads";
import type { BufferAccount, SchedulePostInput, ShareRow } from "./social-shares.types";
import {
  claimShares,
  recordShare,
  type ClaimedShare,
  type SeenShare,
} from "./use-cases/social-shares";

/**
 * Publishing planned posts through Buffer: the steps that call it between transactions. A post goes
 * only when someone presses Schedule post. The hourly job asks what became of it, and sends nothing.
 */

/** Only the live site publishes, and only with a key. Without either, nothing about Buffer shows. */
export function bufferReady(): boolean {
  return marketingIsProduction() && bufferIsSetUp();
}

/** Planned posts with what Buffer has of each. */
export async function withBuffer(posts: StoredPost[]): Promise<SocialPost[]> {
  if (!bufferReady()) return posts.map((post) => ({ ...post, buffer: null }));
  const now = new Date();
  const ids = posts.map((p) => p.id);
  const rows = await listShares(db, ids);
  return posts.map((post) => {
    const own = rows.filter((r) => r.postId === post.id);
    const shares = own.map((r) => shownShare(r, now));
    return { ...post, buffer: { shares, hold: holdProblem(own, now) } };
  });
}

function assertReady(actor: StaffActor): void {
  requireActorCan(actor, { marketing: ["send"] });
  if (!bufferReady()) throw new UserFacingError("Buffer isn't connected.");
}

/** KOS's accounts on the channels a post can have. */
export async function bufferAccountsFlow(): Promise<BufferAccount[]> {
  const channels = await getChannels();
  return SOCIAL_CHANNELS.flatMap((channel) =>
    channels
      .filter((c) => c.service === BUFFER_SERVICE[channel])
      .map(({ id, name, disconnected, locked, paused }) => ({
        id,
        channel,
        name,
        problem: disconnected ? "DISCONNECTED" : locked ? "LOCKED" : null,
        paused,
      }))
  );
}

const NO_ACCESS = "Buffer's API key has no access to this post.";

/** Well inside SENDING_MS, after which a share still being sent counts as lost. */
const SEND_WITHIN_MS = SENDING_MS / 2;

/**
 * Schedules a post in Buffer on each channel still to send. First, what an earlier try left: a
 * share whose answer was lost is looked for, and one Buffer failed to publish is read again, since
 * someone may have sent it from there. The accounts are asked for again too, so a post never goes
 * to one that changed since the confirmation. Then the claim, the image once, and a post a channel.
 * Only a clear no makes a share FAILED, which can be sent again. Without an answer it's UNKNOWN,
 * and nothing sends it again until Buffer's list says it isn't there.
 */
export async function schedulePostFlow(input: SchedulePostInput, actor: StaffActor): Promise<void> {
  assertReady(actor);
  const earlier = (await listShares(db, [input.postId])).filter(
    (s) =>
      statusNow(s, new Date()) === "UNKNOWN" || (s.status === "FAILED" && s.bufferPostId !== null)
  );
  const { refused } = await followShares(earlier, actor);
  if (refused > 0) throw new UserFacingError(NO_ACCESS);
  const accounts = await bufferAccountsFlow();
  for (const { channel, bufferChannelId } of input.accounts) {
    const problem = accountProblem(channel, bufferChannelId, accounts);
    if (problem) throw new UserFacingError(problem);
  }

  const { post, shares } = await runUseCase(claimShares, input, actor);
  let imageId: string;
  try {
    imageId = await uploadImage(imageForBuffer(post.imageUrl ?? ""));
  } catch (error) {
    // Nothing was posted yet, whatever went wrong.
    if (!(error instanceof BufferError)) console.error("[buffer] upload:", error);
    const why = error instanceof BufferError ? error.message : "The image couldn't be sent.";
    for (const share of shares) await record(share, failedOutcome(share, why), actor);
    return;
  }
  for (const share of shares) {
    const outcome = await sendShare(share, post.caption, imageId);
    await record(share, outcome, actor, { made: true });
  }
}

async function sendShare(
  share: ClaimedShare,
  caption: string,
  imageId: string
): Promise<ShareOutcome> {
  if (Date.now() - share.updatedAt.getTime() > SEND_WITHIN_MS) {
    return failedOutcome(share, NOT_IN_BUFFER);
  }
  const created = await createPost({
    channelId: share.bufferChannelId,
    service: BUFFER_SERVICE[share.channel],
    text: caption,
    dueAt: share.dueAt,
    imageId,
  });
  if (created.result === "CREATED") return outcomeOf(created.post, share);
  return created.result === "REFUSED" ? failedOutcome(share, created.why) : unknownOutcome(share);
}

/** An answer that can't be saved is only lost: the share stays SENDING, and is looked for later. */
async function record(
  share: SeenShare,
  outcome: ShareOutcome,
  actor: Actor,
  { made = false } = {}
): Promise<void> {
  await runUseCase(recordShare, { share, outcome, made }, actor).catch((error: unknown) =>
    console.error(`[buffer] Share ${share.id} not recorded:`, error)
  );
}

/** Shares one check asks about one by one. */
const MAX_SINGLE = 20;

/**
 * Asks Buffer about these shares, and records what changed. The posts it took come in one list,
 * since its free plan allows about 100 requests a day; one that isn't in it is read by itself. A
 * share without its post is looked for among the ones made in the minutes it was sent. What the
 * list answers goes first, so one that can't be read never keeps the others waiting. A share the
 * key may not read stays as it is and is counted; any other failure stops the check.
 */
async function followShares(
  shares: ShareRow[],
  actor: Actor
): Promise<{ changed: number; refused: number }> {
  const counts = { changed: 0, refused: 0 };
  const known = shares.filter((s) => s.bufferPostId !== null);
  const listed = known.length > 0 ? await postsOf(known) : new Map<string | null, BufferPost>();
  const single = shares.filter((s) => !listed.has(s.bufferPostId)).slice(0, MAX_SINGLE);

  for (const share of [...shares.filter((s) => listed.has(s.bufferPostId)), ...single]) {
    let outcome: ShareOutcome | null;
    try {
      const post = listed.get(share.bufferPostId);
      outcome = post ? outcomeOf(post, share) : await askAbout(share);
    } catch (error) {
      if (!(error instanceof BufferError) || error.code !== "FORBIDDEN") throw error;
      counts.refused += 1;
      continue;
    }
    if (outcome === null || isUnchanged(share, outcome)) continue;
    const { changed } = await runUseCase(recordShare, { share, outcome }, actor);
    if (changed) counts.changed += 1;
  }
  return counts;
}

/** What Buffer has of what was made since the first of these was sent, by id. */
async function postsOf(shares: ShareRow[]): Promise<Map<string | null, BufferPost>> {
  const first = Math.min(...shares.map((s) => s.createdAt.getTime()));
  const { posts } = await listPosts({ from: new Date(first - SENDING_MS) });
  return new Map(posts.map((p) => [p.id, p]));
}

const isUnchanged = (share: ShareRow, outcome: ShareOutcome): boolean =>
  share.status === outcome.status &&
  share.bufferPostId === outcome.bufferPostId &&
  share.dueAt.getTime() === outcome.dueAt.getTime() &&
  share.error === outcome.error;

/** Null while nobody can say yet. */
async function askAbout(share: ShareRow): Promise<ShareOutcome | null> {
  if (share.bufferPostId !== null) {
    const post = await getPost(share.bufferPostId);
    return post ? outcomeOf(post, share) : failedOutcome(share, goneWords(share, new Date()));
  }
  const { posts, complete } = await listPosts(madeBetween(share));
  const ids = posts.map((p) => p.id);
  const found = findLost(posts, share, await takenBufferPosts(db, ids));
  if (found) return outcomeOf(found, share);
  // Not there, once nobody can still be sending it: it never arrived.
  const over = Date.now() - share.updatedAt.getTime() >= SENDING_MS;
  return complete && over ? failedOutcome(share, NOT_IN_BUFFER) : null;
}

/** Check status: what Buffer says now of each channel of a post it has or may have. */
export async function checkPostFlow(
  { postId }: { postId: string },
  actor: StaffActor
): Promise<void> {
  assertReady(actor);
  const shares = await listShares(db, [postId]);
  const { refused } = await followShares(shares.filter(isWaiting), actor);
  if (refused > 0) throw new UserFacingError(NO_ACCESS);
}

/** Buffer has it or may, and nobody is sending it right now. */
const isWaiting = (share: ShareRow): boolean => {
  const status = statusNow(share, new Date());
  return isOpen(status) && status !== "SENDING";
};

/** A post this long past its time has nothing new to say. Check status still asks. */
const FOLLOWED_DAYS = 30;
const MAX_FOLLOWED = 100;

/**
 * The hourly job: every share Buffer has or may have. It only reads. A share follows what Buffer
 * says: published, failed, moved to another time, or deleted there, which frees the post.
 */
export async function followBufferPostsFlow(now: Date): Promise<JobResult> {
  const counts = { checked: 0, updated: 0, failed: 0 };
  if (!bufferReady()) return { ok: true, counts };
  const dueAfter = new Date(now.getTime() - FOLLOWED_DAYS * 24 * 60 * 60 * 1000);
  const shares = (await openShares(db, dueAfter, MAX_FOLLOWED)).filter(isWaiting);
  counts.checked = shares.length;
  try {
    const { changed, refused } = await followShares(shares, systemActor("buffer-posts"));
    counts.updated = changed;
    counts.failed = refused;
  } catch (error) {
    if (!(error instanceof BufferError)) throw error;
    return { ok: false, counts, notes: [`${error.message} The next run carries on.`] };
  }
  return counts.failed === 0 ? { ok: true, counts } : { ok: false, counts, notes: [NO_ACCESS] };
}
