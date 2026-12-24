import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { socialPosts, socialShares } from "@/database/schema";
import type { ShareOutcome } from "@/features/marketing/domain/social-shares";
import type { SocialPostFields } from "@/features/marketing/marketing.validation";
import {
  listShares,
  openShares,
  takenBufferPosts,
} from "@/features/marketing/queries/social-shares.reads";
import type { ChosenAccount, ReviewedPost } from "@/features/marketing/social-shares.types";
import { createSocialPost, deleteSocialPost, markSocialPost } from "@/features/marketing/use-cases";
import {
  assertNotInBuffer,
  claimShares,
  recordShare,
} from "@/features/marketing/use-cases/social-shares";
import { systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import { runUseCase, type UseCase } from "@/shared/lib/use-case";
import { makeStaff, unique } from "./setup";

/** Claiming and recording a post's channels, against a real database. Buffer is never asked. */

const JOB = systemActor("buffer-posts");

// Far from any other file's days.
const REVIEWED: ReviewedPost = {
  day: "2092-03-10",
  minutes: 18 * 60,
  caption: "Golden hour",
  imageUrl: "https://ik.imagekit.io/example/bow.jpg",
};
const INSTAGRAM: ChosenAccount = { channel: "INSTAGRAM", bufferChannelId: "ig-1" };
const FACEBOOK: ChosenAccount = { channel: "FACEBOOK", bufferChannelId: "fb-1" };

async function makePost(staff: StaffActor, over: Partial<SocialPostFields> = {}): Promise<string> {
  const fields: SocialPostFields = {
    title: "Sunset photo",
    channels: ["INSTAGRAM"],
    format: "PHOTO",
    visual: "",
    campaignId: null,
    ...REVIEWED,
    ...over,
  };
  return (await runUseCase(createSocialPost, { fields }, staff)).postId;
}

const claim = (postId: string, staff: StaffActor, accounts = [INSTAGRAM], now?: Date) =>
  runUseCase(claimShares, { postId, reviewed: REVIEWED, accounts }, staff, { now });

const outcome = (over: Partial<ShareOutcome> = {}): ShareOutcome => ({
  status: "SCHEDULED",
  bufferPostId: unique("buffer"),
  dueAt: new Date("2092-03-10T22:00:00Z"),
  error: null,
  sentAt: null,
  ...over,
});
const failed = outcome({ status: "FAILED", bufferPostId: null, error: "Too long" });

const change: UseCase<string, void> = (ctx, postId) => assertNotInBuffer(ctx, postId);
const postRow = async (id: string) =>
  (await db.select().from(socialPosts).where(eq(socialPosts.id, id)))[0];

describe("a post in Buffer", () => {
  it("is claimed by one of two presses", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff);
    const presses = await Promise.allSettled([claim(postId, staff), claim(postId, staff)]);
    expect(presses.map((p) => p.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await listShares(db, [postId])).toMatchObject([
      {
        channel: "INSTAGRAM",
        bufferChannelId: "ig-1",
        status: "SENDING",
        bufferPostId: null,
        caption: "Golden hour",
        dueAt: new Date("2092-03-10T22:00:00Z"),
      },
    ]);
  });

  it("is retried on the same row, on the account picked then", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff, { channels: ["INSTAGRAM", "FACEBOOK"] });
    const { shares } = await claim(postId, staff, [INSTAGRAM, FACEBOOK]);
    await runUseCase(recordShare, { share: shares[0], outcome: failed }, staff);
    await runUseCase(recordShare, { share: shares[1], outcome: outcome() }, staff);

    const again = await claim(postId, staff, [{ ...INSTAGRAM, bufferChannelId: "ig-2" }]);
    expect(again.shares).toHaveLength(1);
    expect(again.shares[0].id).toBe(shares[0].id);
    expect(await listShares(db, [postId])).toMatchObject([
      { channel: "INSTAGRAM", status: "SENDING", bufferChannelId: "ig-2", error: null },
      { channel: "FACEBOOK", status: "SCHEDULED", bufferChannelId: "fb-1" },
    ]);
  });

  it("can't be changed or marked published until it's free again", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff);
    const mark = (published: boolean) => runUseCase(markSocialPost, { postId, published }, staff);
    await runUseCase(change, postId, staff);
    const { shares } = await claim(postId, staff);
    await expect(runUseCase(change, postId, staff)).rejects.toThrow(ConflictError);
    await expect(mark(true)).rejects.toThrow(ConflictError);
    // The mark can always be taken back.
    await mark(false);
    await runUseCase(recordShare, { share: shares[0], outcome: failed }, staff);
    await runUseCase(change, postId, staff);
    await mark(true);
    await mark(false);

    const [again] = (await claim(postId, staff)).shares;
    await runUseCase(recordShare, { share: again, outcome: outcome({ status: "PUBLISHED" }) }, JOB);
    await mark(true);

    await runUseCase(deleteSocialPost, { postId }, staff);
    expect(await listShares(db, [postId])).toEqual([]);
    await expect(claim(postId, staff)).rejects.toThrow(AccessDenied);
  });
});

describe("Buffer's answer", () => {
  it("changes only the share it was asked about", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff);
    const start = new Date();
    const [first] = (await claim(postId, staff, [INSTAGRAM], start)).shares;
    await runUseCase(recordShare, { share: first, outcome: failed }, staff);
    const [second] = (await claim(postId, staff)).shares;

    // The first try's answer, once the second is under way.
    const late = await runUseCase(recordShare, { share: first, outcome: outcome() }, JOB);
    expect(late).toEqual({ changed: false });
    expect(await listShares(db, [postId])).toMatchObject([{ status: "SENDING" }]);
    expect(await runUseCase(recordShare, { share: second, outcome: outcome() }, JOB)).toEqual({
      changed: true,
    });
  });

  it("keeps when a lost one was sent", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff);
    const start = new Date(Date.now() - 60_000);
    const [share] = (await claim(postId, staff, [INSTAGRAM], start)).shares;
    const lost = outcome({ status: "UNKNOWN", bufferPostId: null });
    await runUseCase(recordShare, { share, outcome: lost }, staff);
    expect(await listShares(db, [postId])).toMatchObject([{ status: "UNKNOWN", updatedAt: start }]);
  });

  it("publishes the post with its last channel", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff, { channels: ["INSTAGRAM", "FACEBOOK"] });
    const { shares } = await claim(postId, staff, [INSTAGRAM, FACEBOOK]);
    const sentAt = new Date("2092-03-10T22:00:05Z");
    const published = () => outcome({ status: "PUBLISHED", sentAt });

    await runUseCase(recordShare, { share: shares[0], outcome: published() }, JOB);
    expect((await postRow(postId)).publishedAt).toBeNull();
    await runUseCase(recordShare, { share: shares[1], outcome: published() }, JOB);
    expect((await postRow(postId)).publishedAt).toEqual(sentAt);
  });

  it("gives a post in Buffer back to the share it was made for", async () => {
    const { actor: staff } = await makeStaff();
    const [mistaken, own] = [await makePost(staff), await makePost(staff)];
    const [a] = (await claim(mistaken, staff)).shares;
    const [b] = (await claim(own, staff)).shares;
    const said = outcome();
    await runUseCase(recordShare, { share: a, outcome: said }, JOB);
    expect(await takenBufferPosts(db, [said.bufferPostId ?? "", "none"])).toEqual(
      new Set([said.bufferPostId])
    );

    await runUseCase(recordShare, { share: b, outcome: said, made: true }, staff);
    expect(await listShares(db, [mistaken])).toMatchObject([
      { status: "FAILED", bufferPostId: null },
    ]);
    expect(await listShares(db, [own])).toMatchObject([
      { status: "SCHEDULED", bufferPostId: said.bufferPostId },
    ]);
  });
});

describe("the hourly job's list", () => {
  it("has the open ones, the next due first", async () => {
    const { actor: staff } = await makeStaff();
    const ids = [await makePost(staff), await makePost(staff), await makePost(staff)];
    const due = [new Date("2093-02-03"), new Date("2093-02-02"), new Date("2093-02-01")];
    for (const [i, postId] of ids.entries()) {
      const [share] = (await claim(postId, staff)).shares;
      const status = i === 2 ? "PUBLISHED" : "SCHEDULED";
      const said = outcome({ status, dueAt: due[i] });
      await runUseCase(recordShare, { share, outcome: said }, JOB);
    }
    const open = await openShares(db, new Date("2093-01-31"), 100);
    expect(open.map((s) => s.postId)).toEqual([ids[1], ids[0]]);
    expect(await openShares(db, new Date("2093-01-31"), 1)).toHaveLength(1);
    expect(await openShares(db, due[1], 100)).toMatchObject([{ postId: ids[0] }]);
  });
});

describe("the table", () => {
  it("holds one row a channel, and none in Buffer without its post there", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff);
    await claim(postId, staff);
    const row = { postId, ...INSTAGRAM, status: "SENDING" as const, dueAt: new Date() };
    await expect(db.insert(socialShares).values(row)).rejects.toThrow();
    await expect(
      db.insert(socialShares).values({ ...row, ...FACEBOOK, status: "SCHEDULED" })
    ).rejects.toThrow();
  });
});
