import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { logEvent } from "@/features/history/log";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { monthOf, teamToday, type LocalDate, type LocalMonth } from "@/shared/domain/local-time";
import { AccessDenied, ConflictError, UserFacingError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import { DEFAULT_VOICE } from "../domain/brand";
import { canGoInEmail } from "../domain/campaign-offer";
import { openDay } from "../domain/studio-clean";
import { WELCOME_BUTTON } from "../domain/welcome-email";
import { insertCampaign } from "../queries/campaigns.writes";
import { insertSocialPost } from "../queries/social-posts.writes";
import { isBoatListed, takenDays, untouchedPosts, type KeptIdea } from "../queries/studio.reads";
import * as writes from "../queries/studio.writes";
import type { BrandVoice, EmailIdea, IdeaContent, KeptPost } from "../studio.validation";
import { requireMarketing } from "./campaign-drafts";
import { deleteSocialPost } from "./social-posts";

/**
 * Idea Studio (marketing:send): the ideas kept, and the posts and campaigns made from them. The
 * model is asked outside, with no transaction open (studio.flow.ts). A person sees and uses their
 * own ideas and the ones the team saved; to anyone else, an idea isn't there.
 */

/** Whose ideas these are: only a person has any. */
function maker(ctx: Ctx): string {
  requireMarketing(ctx);
  if (ctx.actor.kind !== "STAFF") throw new AccessDenied();
  return ctx.actor.userId;
}

/** These ideas in this order, locked, or AccessDenied (404) when one is gone or not theirs to see. */
async function lockedIdeas(ctx: Ctx, ideaIds: readonly string[]): Promise<writes.LockedIdea[]> {
  const byId = new Map(
    (await writes.lockIdeas(ctx.tx, ideaIds, maker(ctx))).map((idea) => [idea.id, idea])
  );
  return ideaIds.map((id) => {
    const idea = byId.get(id);
    if (!idea) throw new AccessDenied("Idea not found.", 404);
    return idea;
  });
}

const rowOf = (ctx: Ctx, content: IdeaContent) => ({
  id: randomUUID(),
  kind: content.kind,
  content,
  createdByUserId: maker(ctx),
  createdAt: ctx.now,
  updatedAt: ctx.now,
});

/** One press of Generate, kept. It also forgets the person's older runs that nobody saved or used. */
export const keepRun: UseCase<{ topic: string; contents: IdeaContent[] }, KeptIdea[]> = async (
  ctx,
  { topic, contents }
) => {
  const userId = maker(ctx);
  const runId = randomUUID();
  const rows = contents.map((content, position) => ({
    ...rowOf(ctx, content),
    runId,
    topic,
    position,
  }));
  await writes.insertIdeas(ctx.tx, rows);
  await writes.pruneRuns(ctx.tx, userId);
  return rows.map(({ id, content }) => ({
    id,
    runId,
    topic,
    content,
    savedAt: null,
    createdAt: ctx.now,
    campaignId: null,
    post: null,
  }));
};

/**
 * A revised idea takes the old one's place. One that a post or a campaign was made from stays, and
 * so does one that someone else revised while the model was writing (`was`: the words it worked
 * from): the revised one is then a new idea beside it, saved when that one was.
 */
export const reviseKeptIdea: UseCase<
  { ideaId: string; was: IdeaContent; content: IdeaContent },
  { ideaId: string }
> = async (ctx, { ideaId, was, content }) => {
  const [idea] = await lockedIdeas(ctx, [ideaId]);
  const unused = idea.campaignId === null && idea.socialPostId === null;
  if (unused && isDeepStrictEqual(idea.content, was)) {
    await writes.updateIdea(ctx.tx, ideaId, { content, updatedAt: ctx.now });
    return { ideaId };
  }
  const { runId, topic, position } = idea;
  const savedAt = idea.savedAt && ctx.now;
  const row = { ...rowOf(ctx, content), runId, topic, position, savedAt };
  await writes.insertIdeas(ctx.tx, [row]);
  return { ideaId: row.id };
};

export const saveIdea: UseCase<{ ideaId: string; saved: boolean }, void> = async (
  ctx,
  { ideaId, saved }
) => {
  const [idea] = await lockedIdeas(ctx, [ideaId]);
  if (saved === (idea.savedAt !== null)) return;
  await writes.updateIdea(ctx.tx, ideaId, { savedAt: saved ? ctx.now : null, updatedAt: ctx.now });
};

/** The post or campaign made from it stays. */
export const deleteIdea: UseCase<{ ideaId: string }, void> = async (ctx, { ideaId }) => {
  await lockedIdeas(ctx, [ideaId]);
  await writes.removeIdea(ctx.tx, ideaId);
};

const insertPost = (
  ctx: Ctx,
  { title, format, channels, minutes, caption, visual, imageUrl }: KeptPost,
  { day, campaignId }: { day: LocalDate; campaignId: string | null }
): Promise<string> =>
  insertSocialPost(ctx.tx, {
    title,
    format,
    channels,
    day,
    minutes,
    caption,
    visual,
    imageUrl,
    campaignId,
    createdByUserId: maker(ctx),
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });

/** Gives each thing its own day: the one it names while that's free and ahead, or the next one. */
async function daysFor(ctx: Ctx) {
  const today = teamToday(ctx.now);
  const taken = new Set(await takenDays(ctx.tx, today));
  return (day: LocalDate | null, weekdaysOnly = false): LocalDate => {
    const open = openDay(day, { today, taken, weekdaysOnly });
    taken.add(open);
    return open;
  };
}

/** "Add to calendar": a planned post from each idea. All of them, or none when one can't be. */
export const planIdeas: UseCase<
  { ideaIds: string[] },
  { posts: { id: string; month: LocalMonth }[] }
> = async (ctx, { ideaIds }) => {
  const chosen = await lockedIdeas(ctx, [...new Set(ideaIds)]);
  if (chosen.some((idea) => idea.socialPostId !== null)) {
    throw new ConflictError("This was already added to the calendar.");
  }
  const dayFor = await daysFor(ctx);
  const posts: { id: string; month: LocalMonth }[] = [];
  for (const { id, content } of chosen) {
    if (content.kind !== "POST") {
      throw new UserFacingError("Create a campaign from this idea instead.");
    }
    const day = dayFor(content.day);
    const postId = await insertPost(ctx, content, { day, campaignId: null });
    await writes.updateIdea(ctx.tx, id, { socialPostId: postId, updatedAt: ctx.now });
    posts.push({ id: postId, month: monthOf(day) });
  }
  return { posts };
};

/** Undo, right after: takes the posts off the calendar again, unless someone has worked on one since. */
export const undoPlan: UseCase<{ postIds: string[] }, void> = async (ctx, { postIds }) => {
  const untouched = await untouchedPosts(ctx.tx, postIds, maker(ctx));
  if (postIds.some((id) => !untouched.includes(id))) {
    throw new ConflictError("A post was changed since. Delete it from the calendar instead.");
  }
  for (const postId of untouched) await deleteSocialPost(ctx, { postId });
};

/** Where the email's button goes, which the model never says. With an offer the email adds its own. */
async function buttonFor(
  ctx: Ctx,
  { buttonLabel, boatId }: EmailIdea,
  offerId: string | null
): Promise<{ buttonLabel: string | null; buttonUrl: string | null }> {
  if (offerId !== null) return { buttonLabel: null, buttonUrl: null };
  if (boatId === null) {
    return { buttonLabel: buttonLabel ?? WELCOME_BUTTON.label, buttonUrl: WELCOME_BUTTON.url };
  }
  // A label for one boat would be wrong on the page of them all.
  if (!(await isBoatListed(ctx.tx, boatId))) {
    return { buttonLabel: WELCOME_BUTTON.label, buttonUrl: WELCOME_BUTTON.url };
  }
  return {
    buttonLabel: buttonLabel ?? "See this boat",
    buttonUrl: `https://www.kosyachts.com/boats/${boatId}`,
  };
}

/**
 * "Create campaign": a draft with the email's words, planned for its day, and its social posts on
 * the calendar. Its SMS isn't filled in, since that costs money and reaches phones: Add SMS offers
 * it (smsOfIdeaFor). Pressed twice, the second gives the first one's campaign.
 */
export const createCampaignFromIdea: UseCase<{ ideaId: string }, { campaignId: string }> = async (
  ctx,
  { ideaId }
) => {
  const [{ content, campaignId: made }] = await lockedIdeas(ctx, [ideaId]);
  if (made !== null) return { campaignId: made };
  if (content.kind !== "EMAIL") throw new UserFacingError("Add this idea to the calendar instead.");

  const offer =
    content.offerId === null ? null : await getOfferSummary(ctx.tx, content.offerId, ctx.now);
  const offerId = offer && canGoInEmail(offer) ? offer.id : null;
  const dayFor = await daysFor(ctx);
  const plannedFor = content.day && dayFor(content.day, true);
  const { title, subject, previewText, heading, body, imageUrl } = content;
  const campaignId = await insertCampaign(ctx.tx, {
    name: title,
    createdBy: maker(ctx),
    now: ctx.now,
    content: {
      subject,
      previewText,
      heading,
      body,
      imageUrl,
      ...(await buttonFor(ctx, content, offerId)),
      offerId,
      textBody: "",
    },
    plannedFor,
  });
  for (const post of content.posts) {
    await insertPost(ctx, post, { day: dayFor(post.day ?? plannedFor), campaignId });
  }
  await writes.updateIdea(ctx.tx, ideaId, { campaignId, updatedAt: ctx.now });
  return { campaignId };
};

const sameVoice = (a: BrandVoice, b: BrandVoice) =>
  a.voice === b.voice &&
  a.avoid === b.avoid &&
  a.samples.join("\n\n") === b.samples.join("\n\n") &&
  a.hashtags.join() === b.hashtags.join();

const NO_VOICE: BrandVoice = { voice: "", avoid: "", samples: [], hashtags: [] };

/** How KOS sounds. Emptied, it goes back to the voice in the code. Saving what's there writes nothing. */
export const saveBrandVoice: UseCase<{ voice: BrandVoice }, void> = async (ctx, { voice }) => {
  const subjectUserId = maker(ctx);
  const before = await writes.lockBrandVoice(ctx.tx);
  const after = sameVoice(voice, NO_VOICE) ? DEFAULT_VOICE : voice;
  if (sameVoice(after, before)) return;
  await writes.updateBrandVoice(ctx.tx, sameVoice(after, DEFAULT_VOICE) ? null : after);
  await logEvent(ctx, {
    subjectUserId,
    type: EVENT_TYPES.BRAND_VOICE_CHANGED,
    summary: "Brand voice changed",
    before,
    after,
  });
};
