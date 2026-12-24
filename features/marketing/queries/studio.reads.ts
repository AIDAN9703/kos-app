import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, min, ne, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  appSettings,
  boats,
  ideas,
  marketingCampaigns,
  offers,
  socialPosts,
} from "@/database/schema";
import {
  localDate,
  monthOf,
  startOfLocalDay,
  TEAM_TIMEZONE,
  type LocalDate,
} from "@/shared/domain/local-time";
import { DEFAULT_VOICE } from "../domain/brand";
import { clicksCounted, shareWords } from "../domain/campaign-results";
import type { Idea, StudioFacts } from "../studio.types";
import { ideaContentSchema, type BrandVoice } from "../studio.validation";

/** Idea Studio's reads: the ideas kept, the brand voice, and what the model is told. Not access-checked: the doors are. */

const i = ideas;
const p = socialPosts;
const c = marketingCampaigns;

// ----------------------------------------------------------------------------
// Ideas
// ----------------------------------------------------------------------------

/** An idea without its warnings, which depend on what's on record today. */
export interface KeptIdea extends Omit<Idea, "warnings"> {
  runId: string;
  topic: string;
}

/** A person's own ideas, and the ones the team saved: anyone else's stay theirs until then. */
export const visibleTo = (userId: string) =>
  or(eq(i.createdByUserId, userId), isNotNull(i.savedAt));

const selectIdeas = (q: Queryable) =>
  q
    .select({
      id: i.id,
      runId: i.runId,
      topic: i.topic,
      content: i.content,
      savedAt: i.savedAt,
      createdAt: i.createdAt,
      campaignId: i.campaignId,
      postId: i.socialPostId,
      postDay: p.day,
    })
    .from(i)
    .leftJoin(p, eq(p.id, i.socialPostId));

type IdeaRow = Awaited<ReturnType<typeof selectIdeas>>[number];

/** Words kept before a change of their shape are left out, never guessed at. */
function toKeptIdeas(rows: readonly IdeaRow[]): KeptIdea[] {
  return rows.flatMap(({ content, postId, postDay, ...idea }) => {
    const kept = ideaContentSchema.safeParse(content);
    if (!kept.success) return [];
    const post =
      postId === null || postDay === null ? null : { id: postId, month: monthOf(postDay) };
    return { ...idea, content: kept.data, post };
  });
}

/** The runs a person keeps without saving anything. */
const RUNS_KEPT = 5;

/** A person's last runs, the newest first. */
export async function lastRunIds(q: Queryable, userId: string): Promise<string[]> {
  const rows = await q
    .select({ runId: i.runId })
    .from(i)
    .where(eq(i.createdByUserId, userId))
    .groupBy(i.runId)
    .orderBy(desc(min(i.createdAt)), i.runId)
    .limit(RUNS_KEPT);
  return rows.map((row) => row.runId);
}

/**
 * The ideas of a person's last runs, the newest run first, in the order they were given. One
 * revised that didn't take the old one's place comes right before it (reviseKeptIdea).
 */
export async function listRecentIdeas(q: Queryable, userId: string): Promise<KeptIdea[]> {
  const runIds = await lastRunIds(q, userId);
  if (runIds.length === 0) return [];
  const rows = await selectIdeas(q)
    .where(and(eq(i.createdByUserId, userId), inArray(i.runId, runIds)))
    .orderBy(asc(i.position), desc(i.createdAt));
  return toKeptIdeas(rows).sort((a, b) => runIds.indexOf(a.runId) - runIds.indexOf(b.runId));
}

/** Past this many, the oldest saved ones aren't shown. */
const SAVED_SHOWN = 100;

/** Everyone's saved ideas, the last saved first. */
export async function listSavedIdeas(q: Queryable): Promise<KeptIdea[]> {
  const rows = await selectIdeas(q)
    .where(isNotNull(i.savedAt))
    .orderBy(desc(i.savedAt), asc(i.id))
    .limit(SAVED_SHOWN);
  return toKeptIdeas(rows);
}

/** One idea, or null when it's gone or not theirs to see. */
export async function getIdea(q: Queryable, id: string, userId: string): Promise<KeptIdea | null> {
  const rows = await selectIdeas(q).where(and(eq(i.id, id), visibleTo(userId)));
  return toKeptIdeas(rows)[0] ?? null;
}

/** The days the other ideas of its run are for, so a revised one keeps off them. */
export async function daysOfRun(
  q: Queryable,
  { id, runId }: Pick<KeptIdea, "id" | "runId">
): Promise<LocalDate[]> {
  const rows = await selectIdeas(q).where(and(eq(i.runId, runId), ne(i.id, id)));
  return toKeptIdeas(rows).flatMap(({ content }) => {
    const posts = content.kind === "EMAIL" ? content.posts : [];
    return [content, ...posts].flatMap(({ day }) => day ?? []);
  });
}

/** The SMS that came with the idea a campaign was made from. */
export async function smsOfIdeaFor(q: Queryable, campaignId: string): Promise<string | null> {
  const rows = await selectIdeas(q).where(eq(i.campaignId, campaignId)).limit(1);
  const content = toKeptIdeas(rows)[0]?.content;
  return (content?.kind === "EMAIL" && content.sms) || null;
}

// ----------------------------------------------------------------------------
// The brand voice
// ----------------------------------------------------------------------------

export const toBrandVoice = (saved: BrandVoice | null | undefined): BrandVoice =>
  saved ?? DEFAULT_VOICE;

export async function getBrandVoice(q: Queryable): Promise<{ voice: BrandVoice; saved: boolean }> {
  const [row] = await q
    .select({ voice: appSettings.brandVoice })
    .from(appSettings)
    .where(eq(appSettings.id, 1));
  return { voice: toBrandVoice(row?.voice), saved: Boolean(row?.voice) };
}

// ----------------------------------------------------------------------------
// What the model is told
// ----------------------------------------------------------------------------

/** The days from this one on with a post or a campaign on them, drafts by their planned day. */
export async function takenDays(q: Queryable, from: LocalDate): Promise<LocalDate[]> {
  const posts = await q.selectDistinct({ day: p.day }).from(p).where(gte(p.day, from));
  const goesAt = sql<Date | null>`coalesce(${c.scheduledAt}, ${c.sentAt})`.mapWith(c.sentAt);
  const campaigns = await q
    .select({ planned: c.plannedFor, goesAt })
    .from(c)
    .where(
      or(
        and(eq(c.status, "DRAFT"), gte(c.plannedFor, from)),
        and(
          inArray(c.status, ["SCHEDULED", "SENT"]),
          gte(goesAt, startOfLocalDay(from, TEAM_TIMEZONE))
        )
      )
    );
  const days = [
    ...posts.map((row) => row.day),
    ...campaigns.map((row) => (row.goesAt ? localDate(row.goesAt, TEAM_TIMEZONE) : row.planned)),
  ];
  return [...new Set(days.filter((day) => day !== null))].sort();
}

const CAMPAIGNS_TOLD = 8;

/** The last campaigns that went out, the newest first, with the image each showed. */
export async function lastSentCampaigns(
  q: Queryable
): Promise<(StudioFacts["campaigns"][number] & { imageUrl: string | null })[]> {
  const rows = await q
    .select({
      sentAt: sql<Date>`${c.sentAt}`.mapWith(c.sentAt),
      subject: c.subject,
      heading: c.heading,
      body: c.body,
      imageUrl: c.imageUrl,
      offerCode: offers.code,
      delivered: c.deliveredCount,
      opened: c.openedCount,
      clicked: c.clickedCount,
    })
    .from(c)
    .leftJoin(offers, eq(offers.id, c.offerId))
    .where(and(eq(c.status, "SENT"), isNotNull(c.sentAt)))
    .orderBy(desc(c.sentAt))
    .limit(CAMPAIGNS_TOLD);
  return rows.map(({ sentAt, delivered, opened, clicked, ...campaign }) => {
    const counts = { delivered: delivered ?? 0, opened: opened ?? 0, clicked: clicked ?? 0 };
    return {
      ...campaign,
      day: localDate(sentAt, TEAM_TIMEZONE),
      results:
        counts.delivered > 0 && clicksCounted(counts)
          ? `${shareWords(counts.opened, counts.delivered)} opened, ${shareWords(counts.clicked, counts.delivered)} clicked`
          : null,
    };
  });
}

/** Whether a boat has a page guests can open. */
export async function isBoatListed(q: Queryable, boatId: string): Promise<boolean> {
  const rows = await q
    .select({ id: boats.id })
    .from(boats)
    .where(and(eq(boats.id, boatId), eq(boats.active, true)));
  return rows.length > 0;
}

/** Of these posts, the ones this person made from an idea and nobody has changed or published since. */
export async function untouchedPosts(
  q: Queryable,
  postIds: readonly string[],
  userId: string
): Promise<string[]> {
  const rows = await q
    .selectDistinct({ id: p.id })
    .from(p)
    .innerJoin(i, eq(i.socialPostId, p.id))
    .where(
      and(
        inArray(p.id, [...postIds]),
        eq(p.createdByUserId, userId),
        eq(p.updatedAt, p.createdAt),
        isNull(p.publishedAt)
      )
    );
  return rows.map((row) => row.id);
}
