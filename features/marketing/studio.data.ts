import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { startAiUse } from "@/features/ai/ai-use.data";
import { aiFailureWords } from "@/features/ai/domain/ai-words";
import { getBoatsForMarketing } from "@/features/boats/boat.data";
import { offerDayWords, offerGives } from "@/features/offers/domain/offer-rules";
import { listOffers } from "@/features/offers/queries/offers.reads";
import { getRegionChoices } from "@/features/settings/regions.data";
import { addDays, teamToday } from "@/shared/domain/local-time";
import { aiReady } from "@/shared/lib/ai/model";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, InvalidFields, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { checkRateLimit } from "@/shared/lib/utils/rate-limit";
import { offerTextsAvailable } from "./campaign-texts.flow";
import { canGoInEmail } from "./domain/campaign-offer";
import { findKeyDate, upcomingKeyDates } from "./domain/key-dates";
import { cutAtWord, ideaWarnings, wordWarnings } from "./domain/studio-clean";
import { boatOfPost, boatsFor, postsToTell, type CaptionFacts } from "./domain/studio-context";
import { idSchema } from "./marketing.validation";
import { getCampaign } from "./queries/campaigns.reads";
import { listSocialPosts } from "./queries/social-posts.reads";
import {
  daysOfRun,
  getBrandVoice,
  getIdea,
  lastSentCampaigns,
  listRecentIdeas,
  listSavedIdeas,
  smsOfIdeaFor,
  takenDays,
  type KeptIdea,
} from "./queries/studio.reads";
import {
  generateIdeasFlow,
  reviseIdeaFlow,
  writeCaptionFlow,
  type Asked,
  type Finish,
} from "./studio.flow";
import type {
  CaptionResult,
  FleetPhotos,
  Idea,
  IdeaRun,
  ReviseResult,
  RunResult,
  StudioFacts,
  StudioOffer,
  StudioPage,
  StudioResult,
} from "./studio.types";
import {
  brandVoiceSchema,
  briefSchema,
  captionSchema,
  planIdeasSchema,
  reviseSchema,
  saveIdeaSchema,
  type Brief,
} from "./studio.validation";
import * as useCases from "./use-cases/studio";

/**
 * Marketing > Idea Studio (marketing:send). A person sees their own ideas and the ones the team
 * saved. Nothing it writes goes anywhere until someone makes a post or a campaign from it.
 */

const assertMarketing = () => assertCan({ marketing: ["send"] });

// ----------------------------------------------------------------------------
// What's on record
// ----------------------------------------------------------------------------

/** The offers that can go in an email, the newest first. */
async function offersToUse(now: Date): Promise<StudioOffer[]> {
  return (await listOffers(db, now)).filter(canGoInEmail).map((o) => ({
    id: o.id,
    code: o.code,
    gives:
      o.status === "COMING_UP"
        ? `${offerGives(o)}, starts ${offerDayWords(o.startsAt, now)}`
        : offerGives(o),
    openTo: o.openTo,
    startsAt: o.startsAt,
    endsAt: o.endsAt,
    booked: o.booked,
  }));
}

/** An idea as its card shows it, checked against what's on record now. */
function checkedAgainst(record: Pick<StudioFacts, "today" | "boats" | "offers">) {
  const sms = offerTextsAvailable();
  return ({ runId: _run, topic: _topic, ...idea }: KeptIdea): Idea => {
    const { content } = idea;
    // Nobody sees its SMS until there's a way to send one.
    const shown = content.kind === "EMAIL" && !sms ? { ...content, sms: "" } : content;
    return { ...idea, warnings: ideaWarnings(shown, record) };
  };
}

/** The runs of some ideas that are in order already. */
function toRuns(ideas: readonly KeptIdea[], toIdea: (idea: KeptIdea) => Idea): IdeaRun[] {
  const runIds = [...new Set(ideas.map((idea) => idea.runId))];
  return runIds.map((runId) => {
    const own = ideas.filter((idea) => idea.runId === runId);
    return {
      runId,
      topic: own[0].topic,
      // A revised idea can be newer than its run.
      createdAt: new Date(Math.min(...own.map((idea) => idea.createdAt.getTime()))),
      ideas: own.map(toIdea),
    };
  });
}

export async function getStudioPage(): Promise<StudioPage> {
  const me = await assertMarketing();
  const now = new Date();
  const today = teamToday(now);
  const [boats, offers, { voice, saved: voiceSaved }, recent, saved] = await Promise.all([
    getBoatsForMarketing(),
    offersToUse(now),
    getBrandVoice(db),
    listRecentIdeas(db, me.id),
    listSavedIdeas(db),
  ]);
  const toIdea = checkedAgainst({ today, boats, offers });
  return {
    ready: aiReady(),
    boats: boats.map(({ id, name, lengthFt, capacity, imageUrl }) => ({
      id,
      name,
      lengthFt,
      capacity,
      imageUrl,
    })),
    offers,
    keyDates: upcomingKeyDates(today),
    voice,
    voiceSaved,
    sms: offerTextsAvailable(),
    recent: toRuns(recent, toIdea),
    saved: saved.map(toIdea),
  };
}

// ----------------------------------------------------------------------------
// Asking the model
// ----------------------------------------------------------------------------

/** On top of the day's limits (startAiUse). */
const PER_MINUTE = { limit: 5, windowMs: 60_000 };

/** One request to the model. What the person can do something about comes back in words. */
async function answer<T extends object>(
  work: (me: SessionUser) => Promise<T>
): Promise<StudioResult<T>> {
  const me = await assertMarketing();
  if (!aiReady()) return { ok: false, message: aiFailureWords("NOT_SET_UP", "Idea Studio") };
  if (!checkRateLimit(`studio:${me.id}`, PER_MINUTE).allowed) {
    return { ok: false, message: "Too many requests. Try again in a minute." };
  }
  try {
    return { ok: true, ...(await work(me)) };
  } catch (error) {
    if (error instanceof InvalidFields) {
      return { ok: false, message: error.message, fieldErrors: error.fieldErrors };
    }
    // No longer signed in, or no longer allowed to: that isn't about the request.
    const refused =
      error instanceof UserFacingError && error.status !== 401 && error.status !== 403;
    if (refused) return { ok: false, message: error.message };
    throw error;
  }
}

/** Counts the request, then asks. Without an answer it throws the sentence to show. */
async function counted<T>(me: SessionUser, ask: (finish: Finish) => Promise<Asked<T>>): Promise<T> {
  const use = await startAiUse({ feature: "STUDIO", userId: me.id });
  if (!use) throw new UserFacingError(aiFailureWords("LIMIT", "Idea Studio"));
  const asked = await ask(use.finish);
  if (!asked.ok) throw new UserFacingError(aiFailureWords(asked.outcome, "Idea Studio"));
  return asked.value;
}

const gone = (field: string, message: string) => new InvalidFields({ [field]: [message] }, message);

type Asks = Pick<Brief, "about" | "theme" | "boatId" | "offerId" | "keyDate">;

/** How far back the posts it's told about go, and how far ahead. */
const POSTS_FROM_DAYS = 60;
const POSTS_TO_DAYS = 30;
/** It hears of the key dates this far ahead; a brief can name a later one. */
const KEY_DATES_TOLD_DAYS = 56;

/** What a request may use, and what its ideas are then checked against. */
async function gather(asks: Asks, revising?: KeptIdea) {
  const now = new Date();
  const today = teamToday(now);
  const [fleet, choices, offers, { voice }, campaigns, posts, taken] = await Promise.all([
    getBoatsForMarketing(),
    getRegionChoices(),
    offersToUse(now),
    getBrandVoice(db),
    lastSentCampaigns(db),
    listSocialPosts(db, {
      from: addDays(today, -POSTS_FROM_DAYS),
      to: addDays(today, POSTS_TO_DAYS),
    }),
    takenDays(db, today),
  ]);
  if (asks.boatId !== null && !fleet.some((b) => b.id === asks.boatId)) {
    throw gone("boatId", "This boat is no longer listed. Select another.");
  }
  if (asks.offerId !== null && !offers.some((o) => o.id === asks.offerId)) {
    throw gone("offerId", "This offer is no longer active. Select another.");
  }
  const keyDate = asks.keyDate === null ? null : findKeyDate(asks.keyDate, today);
  if (asks.keyDate !== null && !keyDate) {
    throw gone("keyDate", "This date has passed. Select another.");
  }

  const soon = upcomingKeyDates(today, KEY_DATES_TOLD_DAYS);
  const { content } = revising ?? {};
  const about = content?.kind === "EMAIL" ? [content, ...content.posts] : content ? [content] : [];
  const regions = choices.filter((r) => fleet.some((b) => b.regionId === r.id));
  const boats = boatsFor(fleet, asks, {
    today,
    regions,
    keyDate,
    shown: [
      ...posts.map((p) => ({ ...p, words: `${p.title} ${p.caption}` })),
      ...campaigns.map((c) => ({ ...c, words: `${c.subject} ${c.heading} ${c.body}` })),
    ],
    already: about.map((idea) => idea.boatId),
  });
  const facts: StudioFacts = {
    today,
    keyDates: keyDate && !soon.some((d) => d.key === keyDate.key) ? [...soon, keyDate] : soon,
    voice,
    regions,
    boats,
    offers,
    campaigns: campaigns.map(({ imageUrl: _image, ...c }) => ({
      ...c,
      body: cutAtWord(c.body, 400),
    })),
    posts: postsToTell(posts, today),
    takenDays: revising
      ? [...new Set([...taken, ...(await daysOfRun(db, revising))])].sort()
      : taken,
  };
  return {
    facts,
    toIdea: checkedAgainst({ today, boats: fleet, offers }),
  };
}

/** "Generate ideas": { kind, about, theme, boatId, offerId, keyDate, channels }. */
export function runStudio(raw: unknown): Promise<RunResult> {
  return answer(async (me) => {
    const brief = parseOrThrow(briefSchema, raw);
    const { facts, toIdea } = await gather(brief);
    const kept = await counted(me, (finish) =>
      generateIdeasFlow({ facts, finish, brief }, staffActor(me))
    );
    const [run] = toRuns(kept, toIdea);
    return { run };
  });
}

/** One idea again, changed: { ideaId, changes }. One that was used or changed meanwhile stays, and gets a new one beside it. */
export function reviseIdea(raw: unknown): Promise<ReviseResult> {
  return answer(async (me) => {
    const { ideaId, changes } = parseOrThrow(reviseSchema, raw);
    const idea = await ideaOr404(ideaId, me.id);
    const asks: Asks = { about: changes, theme: null, boatId: null, offerId: null, keyDate: null };
    const { facts, toIdea } = await gather(asks, idea);
    const revised = await counted(me, (finish) =>
      reviseIdeaFlow({ facts, finish, idea, changes }, staffActor(me))
    );
    return { idea: toIdea(await ideaOr404(revised.ideaId, me.id)) };
  });
}

async function ideaOr404(ideaId: string, userId: string): Promise<KeptIdea> {
  const idea = await getIdea(db, ideaId, userId);
  if (!idea) throw new AccessDenied("Idea not found.", 404);
  return idea;
}

/** "Generate" beside a post's caption, from what its form has so far. */
export function writeCaption(raw: unknown): Promise<CaptionResult> {
  return answer(async (me) => {
    const post = parseOrThrow(captionSchema, raw);
    const now = new Date();
    const today = teamToday(now);
    const [boats, regions, offers, { voice }, campaign] = await Promise.all([
      getBoatsForMarketing(),
      getRegionChoices(),
      offersToUse(now),
      getBrandVoice(db),
      post.campaignId === null ? null : getCampaign(db, post.campaignId, now),
    ]);
    const boat = boatOfPost(post, boats);
    const facts: CaptionFacts = {
      today,
      regions,
      voice,
      boat,
      campaign: campaign && {
        subject: campaign.subject,
        heading: campaign.heading,
        body: campaign.body,
        offer: campaign.offer && canGoInEmail(campaign.offer) ? campaign.offer : null,
      },
    };
    const caption = await counted(me, (finish) => writeCaptionFlow({ facts, post, finish }));
    const about = { boatId: boat?.id ?? null, day: post.day };
    return { caption, warnings: wordWarnings([caption], about, { today, boats, offers }) };
  });
}

// ----------------------------------------------------------------------------
// Using the ideas
// ----------------------------------------------------------------------------

/** Into the team's Saved, or out of it: { ideaId, saved }. */
export async function saveIdea(raw: unknown): Promise<void> {
  const me = await assertMarketing();
  await runUseCase(useCases.saveIdea, parseOrThrow(saveIdeaSchema, raw), staffActor(me));
}

export async function deleteIdea(rawId: unknown): Promise<void> {
  const me = await assertMarketing();
  await runUseCase(useCases.deleteIdea, { ideaId: parseOrThrow(idSchema, rawId) }, staffActor(me));
}

/** "Add to calendar": a planned post from each idea, in their order, and the month of the first. */
export async function planIdeas(raw: unknown): Promise<{ posts: { id: string; month: string }[] }> {
  const me = await assertMarketing();
  return runUseCase(useCases.planIdeas, parseOrThrow(planIdeasSchema, raw), staffActor(me));
}

const undoPlanSchema = z.object({ postIds: planIdeasSchema.shape.ideaIds });

/** Undo, right after planIdeas: the posts it made leave the calendar. */
export async function undoPlan(raw: unknown): Promise<void> {
  const me = await assertMarketing();
  await runUseCase(useCases.undoPlan, parseOrThrow(undoPlanSchema, raw), staffActor(me));
}

/** A draft campaign from an email idea, with its posts. Returns the campaign's id, the same one if pressed twice. */
export async function createCampaignFromIdea(rawId: unknown): Promise<string> {
  const me = await assertMarketing();
  const { campaignId } = await runUseCase(
    useCases.createCampaignFromIdea,
    { ideaId: parseOrThrow(idSchema, rawId) },
    staffActor(me)
  );
  return campaignId;
}

/** The SMS that "Add SMS" starts with, on a campaign made from an idea; null for any other. */
export async function getIdeaSms(rawCampaignId: unknown): Promise<string | null> {
  await assertMarketing();
  const campaignId = idSchema.safeParse(rawCampaignId);
  return campaignId.success ? smsOfIdeaFor(db, campaignId.data) : null;
}

/** { voice, avoid, samples, hashtags } */
export async function saveBrandVoice(raw: unknown): Promise<void> {
  const me = await assertMarketing();
  await runUseCase(
    useCases.saveBrandVoice,
    { voice: parseOrThrow(brandVoiceSchema, raw) },
    staffActor(me)
  );
}

/** The photos of every active boat that has any, by boat. */
export async function getFleetPhotos(): Promise<FleetPhotos[]> {
  const boats = await getBoatsForMarketing();
  return boats.flatMap(({ id, name, imageUrl, gallery }) => {
    const photos = [...new Set([imageUrl ?? "", ...gallery])].filter(Boolean);
    return photos.length === 0 ? [] : [{ boatId: id, name, photos }];
  });
}
