import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { socialPosts } from "@/database/schema";
import type { SocialPostFields } from "@/features/marketing/marketing.validation";
import { listSocialPosts } from "@/features/marketing/queries/social-posts.reads";
import {
  createCampaign,
  createSocialPost,
  deleteCampaignDraft,
  deleteSocialPost,
  markSocialPost,
  moveSocialPost,
  saveSocialPost,
} from "@/features/marketing/use-cases";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { makeStaff } from "./setup";

/** The social posts the team plans, against a real database. Nothing is published anywhere. */

// Far from any other file's days, so a whole month here is this file's own.
const DAY = "2091-03-10";
const MONTH = { from: "2091-03-01", to: "2091-03-31" };
const NOBODY = "00000000-0000-4000-8000-000000000009";

const fields = (over: Partial<SocialPostFields> = {}): SocialPostFields => ({
  title: "Sunset reel",
  channels: ["INSTAGRAM", "TIKTOK"],
  day: DAY,
  minutes: 18 * 60,
  format: "REEL",
  visual: "Wide shot of the bow",
  caption: "Golden hour",
  imageUrl: null,
  campaignId: null,
  ...over,
});

async function makePost(staff: StaffActor, over: Partial<SocialPostFields> = {}) {
  const { postId } = await runUseCase(createSocialPost, { fields: fields(over) }, staff);
  return postId;
}

const rowOf = async (id: string) =>
  (await db.select().from(socialPosts).where(eq(socialPosts.id, id)))[0];

describe("social posts", () => {
  it("lists a stretch of days by day then time, one with no time first", async () => {
    const { actor: staff } = await makeStaff();
    const evening = await makePost(staff);
    const noTime = await makePost(staff, { minutes: null });
    const before = await makePost(staff, { day: "2091-03-02", minutes: 22 * 60 });
    const nextMonth = await makePost(staff, { day: "2091-04-01" });

    const ids = (await listSocialPosts(db, MONTH)).map((p) => p.id);
    expect(ids).toEqual([before, noTime, evening]);

    await runUseCase(moveSocialPost, { postId: nextMonth, day: "2091-03-31" }, staff);
    const moved = (await listSocialPosts(db, MONTH)).at(-1);
    expect(moved).toMatchObject({ id: nextMonth, day: "2091-03-31", minutes: 18 * 60 });

    for (const postId of [evening, noTime, before, nextMonth]) {
      await runUseCase(deleteSocialPost, { postId }, staff);
    }
    expect(await listSocialPosts(db, MONTH)).toEqual([]);
  });

  it("belongs to a campaign, and outlives it", async () => {
    const { actor: staff } = await makeStaff();
    const { campaignId } = await runUseCase(
      createCampaign,
      { starter: "BLANK", offerId: null, plannedFor: null },
      staff
    );
    const postId = await makePost(staff, { campaignId });
    expect(await listSocialPosts(db, { campaignId })).toMatchObject([
      { id: postId, campaign: { id: campaignId } },
    ]);

    await runUseCase(deleteCampaignDraft, { campaignId }, staff);
    expect(await rowOf(postId)).toMatchObject({ campaignId: null, title: "Sunset reel" });
    await runUseCase(deleteSocialPost, { postId }, staff);
  });

  it("is marked published and back, and saved", async () => {
    const { actor: staff } = await makeStaff();
    const postId = await makePost(staff);
    await runUseCase(markSocialPost, { postId, published: true }, staff);
    expect((await rowOf(postId)).publishedAt).not.toBeNull();
    // Changing its words doesn't unpublish it.
    await runUseCase(
      saveSocialPost,
      { postId, fields: fields({ title: "Reel", channels: ["YOUTUBE"], minutes: null }) },
      staff
    );
    const saved = await rowOf(postId);
    expect(saved).toMatchObject({ title: "Reel", channels: ["YOUTUBE"], minutes: null });
    expect(saved.publishedAt).not.toBeNull();
    await runUseCase(markSocialPost, { postId, published: false }, staff);
    expect((await rowOf(postId)).publishedAt).toBeNull();
    await runUseCase(deleteSocialPost, { postId }, staff);
  });

  it("refuses a campaign or a post that's gone, and anyone without marketing:send", async () => {
    const { actor: staff } = await makeStaff();
    await expect(makePost(staff, { campaignId: NOBODY })).rejects.toThrow(InvalidFields);
    for (const act of [
      () => runUseCase(moveSocialPost, { postId: NOBODY, day: DAY }, staff),
      () => runUseCase(markSocialPost, { postId: NOBODY, published: true }, staff),
      () => runUseCase(saveSocialPost, { postId: NOBODY, fields: fields() }, staff),
      () => runUseCase(deleteSocialPost, { postId: NOBODY }, staff),
    ]) {
      await expect(act()).rejects.toThrow(AccessDenied);
    }
    const ops: StaffActor = { ...staff, roles: ["ops"] };
    await expect(makePost(ops)).rejects.toThrow(AccessDenied);
  });

  it("is held to its channels and its clock by the database too", async () => {
    const row = { title: "Odd", day: DAY };
    await expect(db.insert(socialPosts).values({ ...row, channels: [] })).rejects.toThrow();
    await expect(
      db.insert(socialPosts).values({ ...row, channels: ["MYSPACE" as "TIKTOK"] })
    ).rejects.toThrow();
    await expect(
      db.insert(socialPosts).values({ ...row, channels: ["TIKTOK"], minutes: 1440 })
    ).rejects.toThrow();
  });
});
