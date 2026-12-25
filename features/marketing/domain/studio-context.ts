import { formatInTimeZone } from "date-fns-tz";
import type { z } from "zod";
import { categoryLabel } from "@/features/boats/boat-presentation";
import type { MarketingBoat } from "@/features/boats/boat.types";
import { SEARCH_AMENITIES } from "@/features/search/lib/amenities";
import { inSeason, seasonWords } from "@/features/settings/domain/regions";
import type { RegionChoice } from "@/features/settings/settings.types";
import { addDays, diffDays, middayUtc, type LocalDate } from "@/shared/domain/local-time";
import type { RegionId } from "@/shared/domain/values";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import type { CampaignOffer, SocialPost } from "../marketing.types";
import type { StudioFacts } from "../studio.types";
import {
  IDEAS_PER_RUN,
  type Brief,
  type BrandVoice,
  type captionSchema,
  type IdeaContent,
  type KeptPost,
} from "../studio.validation";
import { offerForEmail } from "./campaign-offer";
import type { KeyDate } from "./key-dates";
import { byDayThenTime } from "./social-posts";
import { boatRef, boatsNamed, cutAtWord, splitHashtags } from "./studio-clean";

/**
 * What changes from one request of Idea Studio to the next: the facts it may use and what's asked,
 * after the fixed instructions (studio-prompt.ts). Only what a StudioFacts holds can get in, so
 * never a guest, a lead, a trip, an owner or a cost. Pure.
 */

// ----------------------------------------------------------------------------
// Values
// ----------------------------------------------------------------------------

/** No value can close our tags or open one. */
const escaped = (text: string) => text.replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** On one line, so no value passes for a line of ours. */
const value = (text: string) => escaped(text.replace(/\s+/g, " ").trim());

/** With its paragraphs, as JSON. */
const json = (data: unknown) => escaped(JSON.stringify(data));

const EMAIL = /[^\s@<>(),;:]+@[^\s@<>(),;:]+\.[a-z]{2,}/gi;
/** "+44 20 7946 0123", "(305) 555-0142", "3055550142" and "555-0142", and no date or price. */
const PHONE = new RegExp(
  [
    String.raw`(?:\+|\b00)\d(?:[\s().-]*\d){6,14}(?!\d)`,
    String.raw`(?<![\d$]|\d[.,-])(?:1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]?\d{3}[\s.-]?\d{4}(?![\d-]|,\d)`,
    String.raw`(?<![\d$]|\d[.,-])\d{3}[.-]\d{4}(?![\d-]|,\d)`,
  ].join("|"),
  "g"
);

/** What someone typed, without the email addresses and phone numbers in it: they never go out. */
export const withoutContacts = (typed: string): string =>
  typed.replace(EMAIL, "").replace(PHONE, "").replace(/ {2,}/g, " ").trim();

const typed = (text: string) => value(withoutContacts(text));

/** "2027-02-15 Mon": as the answer writes a day, with its weekday. */
const dayWords = (day: LocalDate) => formatInTimeZone(middayUtc(day), "UTC", "yyyy-MM-dd EEE");

const row = (...cells: (string | null | false)[]) => cells.filter(Boolean).join(" | ");

/** A heading and its lines. With none it says so, or the model would fill it in. */
const section = (title: string, lines: readonly string[]) =>
  lines.length === 0 ? `${title}: none` : [`${title}:`, ...lines].join("\n");

/** Null for a boat with no region, or in one that isn't in the list. */
const regionIn = (regions: readonly RegionChoice[], id: RegionId | null) =>
  regions.find((r) => r.id === id) ?? null;

// ----------------------------------------------------------------------------
// The boats a request is told about
// ----------------------------------------------------------------------------

const BOATS_MAX = 15;
/** Listed this lately, a boat is news. */
const NEW_DAYS = 30;
/** How far ahead the model is told to plan when the brief names no day (studio-prompt.ts). */
const PLAN_DAYS = 30;

/** Something that went out, or is on the calendar, and what it showed. */
interface Shown {
  day: LocalDate;
  imageUrl: string | null;
  words: string;
}

const amenitiesOf = (boat: MarketingBoat) =>
  SEARCH_AMENITIES.filter((a) =>
    boat.features.some((f) => a.words.some((word) => f.toLowerCase().includes(word)))
  );

const shows = (boat: MarketingBoat, imageUrl: string | null) =>
  imageUrl !== null && (imageUrl === boat.imageUrl || boat.gallery.includes(imageUrl));

const hasAmenity = (boat: MarketingBoat, id: string) => amenitiesOf(boat).some((a) => a.id === id);

/** Whether it can take the charter the brief is about: enough guests, and something to do it with. */
function suits(boat: MarketingBoat, brief: Pick<Brief, "theme" | "about">): boolean {
  const guests = Number(/(\d{1,3})\s*(?:guests|people)/i.exec(brief.about)?.[1] ?? 0);
  if (boat.capacity < guests) return false;
  if (brief.theme === "Fishing") return boat.category === "FISHING" || hasAmenity(boat, "fishing");
  return brief.theme !== "Water sports" || hasAmenity(boat, "toys");
}

/** The last day it was in a picture or named, "" for never. */
function lastShown(boat: MarketingBoat, shown: readonly Shown[]): LocalDate | "" {
  const name = boat.name.toLowerCase();
  return shown.reduce<LocalDate | "">(
    (last, s) =>
      s.day > last && (shows(boat, s.imageUrl) || s.words.toLowerCase().includes(name))
        ? s.day
        : last,
    ""
  );
}

/**
 * The boats to write about: the one the brief names, or else the ones in season with a photo, the
 * ones that suit the brief first, and of those the ones shown longest ago, the newest first.
 * `already`: the boats an idea being revised is about, which always stay.
 */
export function boatsFor(
  boats: readonly MarketingBoat[],
  brief: Pick<Brief, "boatId" | "theme" | "about">,
  o: {
    today: LocalDate;
    regions: readonly RegionChoice[];
    keyDate: KeyDate | null;
    shown: readonly Shown[];
    already?: readonly (string | null)[];
  }
): MarketingBoat[] {
  if (brief.boatId !== null) return boats.filter((b) => b.id === brief.boatId);
  // By then a season may have begun.
  const days = o.keyDate ? [o.keyDate.from] : [o.today, addDays(o.today, PLAN_DAYS)];
  const months = days.map((day) => Number(day.slice(5, 7)));
  const goesOut = (regionId: RegionId | null) => {
    const region = regionIn(o.regions, regionId);
    return region !== null && months.some((month) => inSeason(region, month));
  };
  const already = boats.filter((b) => o.already?.includes(b.id));
  const others = boats.filter((b) => !already.includes(b));
  const ready = others.filter((b) => b.imageUrl !== null && goesOut(b.regionId));
  const sorted = (ready.length > 0 ? ready : others)
    .map((boat) => ({ boat, suits: suits(boat, brief), last: lastShown(boat, o.shown) }))
    .sort(
      (a, b) =>
        Number(b.suits) - Number(a.suits) ||
        a.last.localeCompare(b.last) ||
        b.boat.listedAt.getTime() - a.boat.listedAt.getTime()
    )
    .map(({ boat }) => boat);
  return [...already, ...sorted].slice(0, BOATS_MAX);
}

/**
 * The boat a post is about: the one in its photo, or else the one its title or visual direction
 * names. Null when it could be two, since another boat's facts are worse than none.
 */
export function boatOfPost(
  post: Pick<z.output<typeof captionSchema>, "imageUrl" | "title" | "visual">,
  boats: readonly MarketingBoat[]
): MarketingBoat | null {
  const shown = boats.filter((b) => shows(b, post.imageUrl));
  const found = shown.length === 1 ? shown : boatsNamed([post.title, post.visual], boats);
  return found.length === 1 ? found[0] : null;
}

const POSTS_MAX = 20;

/** The posts a request is told about: the ones nearest today, by day. */
export function postsToTell(
  posts: readonly Pick<
    SocialPost,
    "day" | "minutes" | "title" | "channels" | "caption" | "publishedAt"
  >[],
  today: LocalDate
): StudioFacts["posts"] {
  const away = (post: { day: LocalDate }) => Math.abs(diffDays(post.day, today));
  return [...posts]
    .sort((a, b) => away(a) - away(b))
    .slice(0, POSTS_MAX)
    .sort(byDayThenTime)
    .map((post) => ({
      day: post.day,
      title: post.title,
      channels: post.channels,
      published: post.publishedAt !== null,
      caption: cutAtWord(post.caption, 200),
    }));
}

// ----------------------------------------------------------------------------
// The context
// ----------------------------------------------------------------------------

const fromPrice = ({ cents, lasts }: NonNullable<MarketingBoat["from"]>) =>
  `from ${formatCents(cents, { showZeroCents: false })} for ${lasts}, service fee included`;

function boatLines(
  boat: MarketingBoat,
  index: number,
  { today, regions }: Pick<CaptionFacts, "today" | "regions">,
  full: boolean
): string[] {
  const region = regionIn(regions, boat.regionId);
  const listed = formatInTimeZone(boat.listedAt, "UTC", "yyyy-MM-dd");
  const amenities = amenitiesOf(boat).map((a) => a.label.toLowerCase());
  const line = row(
    boatRef(index),
    value(boat.name),
    categoryLabel(boat.category),
    value([boat.make, boat.model].filter(Boolean).join(" ")),
    boat.lengthFt !== null && `${boat.lengthFt} ft`,
    `up to ${plural(boat.capacity, "guest")}`,
    boat.location && value(boat.location),
    region && value(region.name),
    boat.from && fromPrice(boat.from),
    amenities.join(", "),
    diffDays(today, listed) <= NEW_DAYS && "new to the fleet"
  );
  // Owners write these, some with their own number in them.
  const features = value(cutAtWord(withoutContacts(boat.features.join(", ")), 400));
  const description = value(cutAtWord(withoutContacts(boat.description ?? ""), 600));
  return [
    line,
    ...(full && features ? [`Features: ${features}`] : []),
    ...(full && description ? [`Description: ${description}`] : []),
  ];
}

const keyDateWords = (d: KeyDate) =>
  d.from === d.to
    ? `${d.name}, ${dayWords(d.from)}`
    : `${d.name}, ${dayWords(d.from)} to ${dayWords(d.to)}`;

function offerLine(
  o: Pick<CampaignOffer, "code" | "gives" | "endsAt">,
  today: LocalDate,
  booked?: number
): string {
  const { bookBy } = offerForEmail(o, middayUtc(today));
  return row(
    o.code,
    value(o.gives),
    bookBy ? `last day ${bookBy}` : "no last day",
    booked !== undefined && plural(booked, "booking")
  );
}

const voiceLines = (voice: BrandVoice): string[] => [
  `Brand voice: ${value(voice.voice) || "none"}`,
  `Words to avoid: ${value(voice.avoid) || "none"}`,
  section(
    "Sample captions",
    voice.samples.map((s) => `- ${value(s)}`)
  ),
  `Hashtags added to every caption: ${value(voice.hashtags.join(", ")) || "none"}`,
];

const inContext = (lines: readonly string[]) => ["<context>", ...lines, "</context>"].join("\n");
const inBrief = (lines: readonly (string | false | null | undefined)[]) =>
  ["<brief>", ...lines.filter(Boolean), "</brief>"].join("\n");

/** Everything a run or a revision may use. */
function contextOf(facts: StudioFacts): string {
  const { today } = facts;
  const onlyOne = facts.boats.length === 1;
  return inContext([
    `Today: ${dayWords(today)}`,
    section(
      "Key dates",
      facts.keyDates.map((d) => `- ${keyDateWords(d)}`)
    ),
    section(
      "Regions and their seasons",
      facts.regions.map((r) => `- ${value(r.name)}: ${seasonWords(r)}`)
    ),
    ...voiceLines(facts.voice),
    section(
      "Boats",
      facts.boats.flatMap((b, i) => boatLines(b, i, facts, onlyOne))
    ),
    section(
      "Offers",
      facts.offers.map((o) => offerLine(o, today, o.booked))
    ),
    section(
      "Sent campaigns",
      facts.campaigns.map((c) =>
        row(
          c.day,
          `subject: ${value(c.subject)}`,
          c.heading && `headline: ${value(c.heading)}`,
          c.offerCode && `offer: ${c.offerCode}`,
          c.results,
          c.body && `body: ${value(c.body)}`
        )
      )
    ),
    section(
      "Recent and planned posts",
      facts.posts.map((p) =>
        row(
          p.day,
          p.published ? "published" : "planned",
          p.channels.join(", "),
          typed(p.title),
          p.published && value(p.caption)
        )
      )
    ),
    `Days already taken: ${facts.takenDays.join(", ") || "none"}`,
  ]);
}

// ----------------------------------------------------------------------------
// The requests
// ----------------------------------------------------------------------------

/** What a run was about, for its heading: the brief's first words, or what was picked. */
export function runTopic(brief: Brief, facts: Pick<StudioFacts, "keyDates" | "boats" | "offers">) {
  return (
    cutAtWord(withoutContacts(brief.about).replace(/\s+/g, " "), 60) ||
    (brief.theme ??
      facts.keyDates.find((d) => d.key === brief.keyDate)?.name ??
      facts.boats.find((b) => b.id === brief.boatId)?.name ??
      facts.offers.find((o) => o.id === brief.offerId)?.code ??
      (brief.kind === "POST" ? "Social posts" : "Email campaign"))
  );
}

/** "Generate ideas" */
export function runPrompt(facts: StudioFacts, brief: Brief): string {
  const about = typed(brief.about);
  const boat = facts.boats.findIndex((b) => b.id === brief.boatId);
  const offer = facts.offers.find((o) => o.id === brief.offerId);
  const keyDate = facts.keyDates.find((d) => d.key === brief.keyDate);
  const n = IDEAS_PER_RUN[brief.kind];
  return [
    contextOf(facts),
    inBrief([
      brief.kind === "POST"
        ? `Write: ${n} social post ideas`
        : `Write: ${n} email campaign ideas, each with 2 supporting social posts`,
      about && `Brief: ${about}`,
      brief.channels.length > 0 && `Channels: ${brief.channels.join(", ")}`,
      brief.theme && `Theme: ${brief.theme}`,
      boat >= 0 && `Boat: ${boatRef(boat)}`,
      offer && `Offer: ${offer.code}`,
      keyDate && `Key date: ${keyDateWords(keyDate)}`,
    ]),
  ].join("\n");
}

/** "Revise": one idea again, with what to change. */
export function revisePrompt(facts: StudioFacts, idea: IdeaContent, changes: string): string {
  // As the model writes it: with references for our ids, and no photo's address.
  const boat = (id: string | null) => {
    const index = facts.boats.findIndex((b) => b.id === id);
    return index < 0 ? null : boatRef(index);
  };
  const post = ({ boatId, boatName: _name, imageUrl: _image, caption, ...p }: KeptPost) => {
    const { words, hashtags } = splitHashtags(caption);
    return { ...p, caption: words, hashtags, boat: boat(boatId) };
  };
  const { kind } = idea;
  let current: unknown;
  if (idea.kind === "POST") {
    current = post(idea);
  } else {
    const { boatId, boatName: _name, imageUrl: _image, offerId: _offer, posts, ...email } = idea;
    current = { ...email, boat: boat(boatId), posts: posts.map(post) };
  }
  return [
    contextOf(facts),
    inBrief([
      `Rewrite this one ${kind === "POST" ? "social post" : "email campaign"} idea and return exactly one idea. Keep what the changes don't ask about.`,
      `Current idea: ${json(current)}`,
      `Changes: ${typed(changes)}`,
    ]),
  ].join("\n");
}

/** What a caption may use beside the post's own fields. */
export interface CaptionFacts {
  today: LocalDate;
  regions: readonly RegionChoice[];
  voice: BrandVoice;
  /** The one the post is about (boatOfPost). */
  boat: MarketingBoat | null;
  /** The campaign the post is part of. */
  campaign: {
    subject: string;
    heading: string;
    body: string;
    /** Only while it can go in an email. */
    offer: Pick<CampaignOffer, "code" | "gives" | "endsAt"> | null;
  } | null;
}

/** "Generate" beside a post's caption. */
export function captionPrompt(facts: CaptionFacts, post: z.output<typeof captionSchema>): string {
  const { today, voice, boat, campaign } = facts;
  return [
    inContext([
      `Today: ${dayWords(today)}`,
      ...voiceLines(voice),
      section("Boats", boat ? boatLines(boat, 0, facts, true) : []),
      section("Offers", campaign?.offer ? [offerLine(campaign.offer, today)] : []),
      ...(campaign
        ? [
            section("The email campaign this post is part of", [
              `Subject line: ${value(campaign.subject)}`,
              `Headline: ${value(campaign.heading)}`,
              `Body: ${json(cutAtWord(campaign.body, 1000))}`,
            ]),
          ]
        : []),
    ]),
    inBrief([
      "Write: the caption of one social post, and its hashtags",
      post.title && `Title: ${typed(post.title)}`,
      `Channels: ${post.channels.join(", ")}`,
      post.format && `Format: ${post.format}`,
      post.visual && `Visual direction: ${typed(post.visual)}`,
      boat && `Boat: ${boatRef(0)}`,
      post.day && `Date: ${dayWords(post.day)}`,
      post.caption && `Caption so far: ${json(withoutContacts(post.caption))}`,
    ]),
  ].join("\n");
}
