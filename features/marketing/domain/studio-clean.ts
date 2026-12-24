import type { MarketingBoat } from "@/features/boats/boat.types";
import { bookByDay, cleanOfferCode, offerDayWords } from "@/features/offers/domain/offer-rules";
import {
  addDays,
  diffDays,
  localDate,
  middayUtc,
  TEAM_TIMEZONE,
  type LocalDate,
} from "@/shared/domain/local-time";
import { gsmSafe } from "@/shared/domain/sms";
import { SOCIAL_CHANNELS, type SocialChannel } from "@/shared/domain/values";
import { CAPTION_MAX, daySchema, POST_TITLE_MAX, VISUAL_MAX } from "../marketing.validation";
import type { StudioFacts, StudioOffer } from "../studio.types";
import {
  HASHTAGS_MAX,
  IDEAS_PER_RUN,
  type Brief,
  type EmailIdea,
  type IdeaContent,
  type KeptPost,
  type ModelEmail,
  type ModelPost,
} from "../studio.validation";
import { offerForEmail } from "./campaign-offer";
import { TEXT_BODY_MAX, textProblem } from "./campaign-text";
import { placeholderProblems } from "./placeholder";

/**
 * What Idea Studio keeps of the model's answer. Nothing in it is trusted: a boat, a code, a channel
 * or a day has to be one KOS gave, and the words are held to what the tables take. What only a
 * person can judge (a price, a gap) is said beside the idea instead (ideaWarnings). Pure.
 */

// ----------------------------------------------------------------------------
// The words
// ----------------------------------------------------------------------------

/** At most `max` characters, never ending inside a word. */
export function cutAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const lastSpace = text.slice(0, max + 1).search(/\s\S*$/);
  return text.slice(0, lastSpace > 0 ? lastSpace : max).replace(/[\s,;:]+$/, "");
}

const TLD = "com|net|org|co|io|ly|ee|app|info|biz";
/** Also words ("on the bay.To book"), so only one with a path is an address: "wa.me/1305". */
const WORD_TLD = "me|link|us|gl|to";
/** Where an address ends: before the full stop or bracket after it. */
const END = String.raw`(?=[.,;:!?)\]'"]*(?:\s|$))`;
/** An email or web address, with the "at" or "on" before it and without the full stop after it. */
const ADDRESS = new RegExp(
  String.raw`(?:\b(?:at|on|via|visit)\s+)?(?:\S+@(?:[a-z0-9-]+\.)+[a-z]{2,}|(?:https?:\/\/|www\.)\S+?${END}|\b(?:[a-z0-9-]+\.)+(?:(?:${TLD})\b(?:\/\S*?${END})?|(?:${WORD_TLD})\/\S*?${END}))`,
  "gi"
);

const PAUSE = String.raw`[^\S\n]*(?:[–—―]|--+)[^\S\n]*`;

/** Long dashes read as machine-written. A range gets "to", a pair of names a hyphen, a pause a comma. */
function withoutLongDashes(text: string): string {
  return text
    .replace(/(\d|\b[ap]\.?m\.?)\s*–\s*(?=\d)/gi, "$1 to ")
    .replace(/(?<=\p{L})–(?=\p{L})/gu, "-")
    .replace(new RegExp(`^${PAUSE}`, "gm"), "")
    .replace(new RegExp(`${PAUSE}(?=$|[.,;:!?])`, "gm"), "")
    .replace(new RegExp(`([.,;:!?])${PAUSE}`, "g"), "$1 ")
    .replace(new RegExp(PAUSE, "g"), ", ");
}

/** The words as they're kept, in their paragraphs. A markdown link keeps its words. */
function tidy(text: string): string {
  return withoutLongDashes(
    text
      .replace(/\r\n?/g, "\n")
      .replace(/\[([^\]\n]+)\]\([^)\s]*\)/g, "$1")
      .replace(ADDRESS, "")
  )
    .replace(/[^\S\n]+/g, " ")
    .replace(/ +(?=[.,;:!?\n])/g, "")
    .replace(/\n +/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const block = (text: string, max: number) => cutAtWord(tidy(text), max);
const line = (text: string, max: number) => cutAtWord(tidy(text).replace(/\n+/g, " "), max);

/** " sea ray 45 ": a text's words alone, to find whole ones in it. */
const wordsOf = (text: string) =>
  ` ${(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(" ")} `;

/** The boats these texts name. "Sea Ray 45" names that boat, and not the one called "Sea Ray" too. */
export function boatsNamed(
  texts: readonly string[],
  boats: readonly MarketingBoat[]
): MarketingBoat[] {
  const words = texts.map(wordsOf).join("|");
  const named = boats
    .map((boat) => ({ boat, name: wordsOf(boat.name) }))
    .filter(({ name }) => words.includes(name));
  const inLonger = (name: string) => named.some((n) => n.name !== name && n.name.includes(name));
  return named.filter(({ name }) => !inLonger(name)).map(({ boat }) => boat);
}

/** Added to every text by campaignText. */
const STOP_WORDS = /\s*\b(?:reply|text) stop\b[^.\n]*\.?/gi;

// ----------------------------------------------------------------------------
// Hashtags
// ----------------------------------------------------------------------------

/** "#Miami Boat Days" as "MiamiBoatDays", each once, at most five. */
function cleanHashtags(raw: readonly string[]): string[] {
  const kept = new Map<string, string>();
  for (const typed of raw) {
    const tag = typed.replace(/[^\p{L}\p{N}_]/gu, "");
    // The apps take no hashtag that is only a number.
    if (/\p{L}/u.test(tag) && tag.length <= 50 && !kept.has(tag.toLowerCase())) {
      kept.set(tag.toLowerCase(), tag);
    }
  }
  return [...kept.values()].slice(0, HASHTAGS_MAX);
}

/** A caption's words, and the hashtags at its end. */
export function splitHashtags(caption: string): { words: string; hashtags: string[] } {
  const end = /(?:(?:^|\s)#[\p{L}\p{N}_]+)+\s*$/u.exec(caption)?.[0] ?? "";
  return {
    words: caption.slice(0, caption.length - end.length).trim(),
    hashtags: end.match(/[\p{L}\p{N}_]+/gu) ?? [],
  };
}

/**
 * A caption as it's kept: its words, then the team's own hashtags and the model's. Empty when it
 * has no words.
 */
export function cleanCaption(
  answer: { caption: string; hashtags: readonly string[] },
  ours: readonly string[]
): string {
  const { words, hashtags } = splitHashtags(tidy(answer.caption));
  if (!words) return "";
  const tags = cleanHashtags([...ours, ...answer.hashtags, ...hashtags]).map((t) => `#${t}`);
  if (tags.length === 0) return cutAtWord(words, CAPTION_MAX);
  const end = `\n\n${tags.join(" ")}`;
  return cutAtWord(words, CAPTION_MAX - end.length) + end;
}

// ----------------------------------------------------------------------------
// The day
// ----------------------------------------------------------------------------

/** A day further ahead than this is a slip of the model's. */
const DAYS_AHEAD_MAX = 366;

const isWeekend = (d: LocalDate) => [0, 6].includes(middayUtc(d).getUTCDay());

/**
 * The day something goes on: its own when nothing is on it, else the next free one. One with no
 * day, or whose day has passed, starts looking tomorrow.
 */
export function openDay(
  day: LocalDate | null,
  o: { today: LocalDate; taken: ReadonlySet<LocalDate>; weekdaysOnly?: boolean }
): LocalDate {
  let open = day !== null && day >= o.today ? day : addDays(o.today, 1);
  while (o.taken.has(open) || (o.weekdaysOnly && isWeekend(open))) open = addDays(open, 1);
  return open;
}

/** Minutes after midnight on a half hour, or null for a time no day has. */
function halfHour(minutes: number | null): number | null {
  if (minutes === null) return null;
  const rounded = Math.round(minutes / 30) * 30;
  return rounded >= 0 && rounded < 1440 ? rounded : null;
}

// ----------------------------------------------------------------------------
// The ideas
// ----------------------------------------------------------------------------

/** What a boat is called in the request, and so in the answer: the first one is "B1". */
export const boatRef = (index: number): string => `B${index + 1}`;

type Picked = Pick<Brief, "kind" | "channels" | "boatId" | "offerId">;

type Cleaner = ReturnType<typeof cleanerFor>;

function cleanerFor(facts: StudioFacts, brief: Picked) {
  const { today } = facts;
  const taken = new Set(facts.takenDays);
  return {
    /** The boat it's about, with its photo. Without one it knows, the boat the brief named. */
    boat(ref: string | null): Pick<KeptPost, "boatId" | "boatName" | "imageUrl"> {
      const asked = ref?.trim().toUpperCase();
      const boat =
        facts.boats.find((_, i) => boatRef(i) === asked) ??
        facts.boats.find((b) => b.id === brief.boatId);
      return {
        boatId: boat?.id ?? null,
        boatName: boat?.name ?? null,
        imageUrl: boat?.imageUrl ?? null,
      };
    },
    offer: (code: string | null) =>
      facts.offers.find((o) => code !== null && o.code === cleanOfferCode(code)) ?? null,
    /** The brief's channels, or any when it names none. */
    channels(asked: readonly SocialChannel[]): SocialChannel[] {
      const any = brief.channels.length === 0;
      const kept = (any ? SOCIAL_CHANNELS : brief.channels).filter((c) => asked.includes(c));
      if (kept.length > 0) return kept;
      return any ? ["INSTAGRAM"] : brief.channels;
    },
    /** Its day, which no other idea gets then. Null when it named none, or one too far ahead. */
    day(raw: string | null, weekdaysOnly = false): LocalDate | null {
      const asked = daySchema.safeParse(raw?.trim());
      if (!asked.success || diffDays(asked.data, today) > DAYS_AHEAD_MAX) return null;
      const day = openDay(asked.data, { today, taken, weekdaysOnly });
      taken.add(day);
      return day;
    },
    caption: (post: ModelPost) => cleanCaption(post, facts.voice.hashtags),
  };
}

/** Null without a title or a caption. */
function cleanPost(p: ModelPost, c: Cleaner): KeptPost | null {
  const title = line(p.title, POST_TITLE_MAX);
  const caption = c.caption(p);
  if (!title || !caption) return null;
  return {
    title,
    format: p.format,
    channels: c.channels(p.channels),
    day: c.day(p.day),
    minutes: halfHour(p.minutes),
    caption,
    visual: block(p.visual, VISUAL_MAX),
    ...c.boat(p.boat),
    offerCode: c.offer(p.offerCode)?.code ?? null,
  };
}

/** Null without a title, a subject line or a body. The offer the brief named is always its offer. */
function cleanEmail(e: ModelEmail, c: Cleaner, pickedOffer: StudioOffer | null): EmailIdea | null {
  const title = line(e.title, POST_TITLE_MAX);
  const subject = line(e.subject, 150);
  const body = block(e.body, 20_000);
  if (!title || !subject || !body) return null;
  const offer = pickedOffer ?? c.offer(e.offerCode);
  return {
    kind: "EMAIL",
    title,
    angle: line(e.angle, 400),
    subject,
    previewText: line(e.previewText, 200),
    heading: line(e.heading, 150),
    body,
    // With an offer the email adds the offer's own button.
    buttonLabel: offer ? null : line(e.buttonLabel, 40) || null,
    day: c.day(e.day, true),
    sms: cutAtWord(gsmSafe(line(e.sms.replace(STOP_WORDS, ""), TEXT_BODY_MAX)), TEXT_BODY_MAX),
    ...c.boat(e.boat),
    offerId: offer?.id ?? null,
    offerCode: offer?.code ?? null,
    posts: e.posts.flatMap((p) => cleanPost(p, c) ?? []).slice(0, 2),
  };
}

/** The ideas of one answer that can be kept, in its order, never two on one day. */
export function cleanIdeas(
  answer: readonly (ModelPost | ModelEmail)[],
  facts: StudioFacts,
  brief: Picked
): IdeaContent[] {
  const cleaner = cleanerFor(facts, brief);
  const pickedOffer = facts.offers.find((o) => o.id === brief.offerId) ?? null;
  const kept: IdeaContent[] = [];
  for (const idea of answer) {
    if (kept.length === IDEAS_PER_RUN[brief.kind]) break;
    if ("subject" in idea) {
      const email = cleanEmail(idea, cleaner, pickedOffer);
      if (email) kept.push(email);
    } else {
      const post = cleanPost(idea, cleaner);
      if (post) kept.push({ kind: "POST", ...post });
    }
  }
  return kept;
}

// ----------------------------------------------------------------------------
// What to check
// ----------------------------------------------------------------------------

/** With how long it buys, when that follows in digits: "$1,250 for 4 hours". */
const PRICE = /\$\s?\d+(?:,\d{3})*(?:\.\d+)?(?:\s?k\b)?(?:\s+for\s+\d+\s+(?:hour|day|week)s?\b)?/gi;
const LASTS = /\d+\s+(?:hour|day|week)s?$/i;
const PERCENT = /\d+(?:\.\d+)?\s?(?:%|percent\b)/gi;
const ALL_IN = /\ball-in\b(?!-)|\ball[- ]inclusive\b/gi;
const GRATUITY =
  /\bgratuit(?:y|ies)\b|\btip(?:s|ping)?\s+(?:for\s+)?(?:the|your)\s+(?:captain|crew)\b/gi;
/** A code someone would type: "code HOLIDAY". */
const TYPED_CODE = /(?<=\b(?:[Cc]ode|CODE):?\s+)[A-Z0-9]{4,20}\b/g;

const allOf = (texts: readonly string[], pattern: RegExp): string[] =>
  texts.flatMap((text) => text.match(pattern) ?? []);

/** "$1,250 for 4 hours" is 1250, "$1.2k" 1200 and "10%" 10. */
const amount = (words: string): number =>
  parseFloat(words.replace(/[$,\s]/g, "")) * (/\d\s?k\b/i.test(words) ? 1000 : 1);

type OnRecord = Pick<StudioFacts, "today" | "boats" | "offers">;

/** Why this offer won't work for the idea on its day, or null. */
function offerProblem(code: string, day: LocalDate | null, facts: OnRecord): string | null {
  const offer = facts.offers.find((o) => o.code === code);
  if (!offer) return `${code} isn't an active offer.`;
  if (day === null) return null;
  const dayWords = (at: Date) => offerDayWords(at, middayUtc(facts.today));
  if (day < localDate(offer.startsAt, TEAM_TIMEZONE)) {
    return `${code} starts on ${dayWords(offer.startsAt)}, after this date.`;
  }
  if (offer.endsAt === null || day <= bookByDay(offer.endsAt)) return null;
  return `${code} ends on ${dayWords(offer.endsAt)}, before this date.`;
}

/** The offers and boats an idea is about that aren't there any more. */
function goneSince(
  idea: Pick<KeptPost, "offerCode" | "day" | "boatId" | "boatName">,
  facts: OnRecord
) {
  const { offerCode, day, boatId, boatName } = idea;
  const listed = boatId === null || facts.boats.some((b) => b.id === boatId);
  return [
    offerCode === null ? null : offerProblem(offerCode, day, facts),
    listed ? null : `${boatName} is no longer listed.`,
  ];
}

/**
 * The prices in some words that aren't on record: neither an offer's, nor the "from" price of the
 * boat they're about or of one they name, for the time it buys.
 */
function unknownPrices(
  texts: readonly string[],
  boatId: string | null,
  { boats, offers }: OnRecord
): string[] {
  const said = allOf(texts, PRICE);
  if (said.length === 0) return [];
  const named = boatsNamed(texts, boats);
  // Words about no boat may give any boat's price.
  const about =
    boatId === null && named.length === 0
      ? boats
      : [...named, ...boats.filter((b) => b.id === boatId)];
  const prices = about.flatMap((b) => b.from ?? []);
  const offered = allOf(
    offers.map((o) => o.gives),
    PRICE
  ).map(amount);
  // "for 4 hour charters" is 4 hours too.
  const lengthOf = (time: string) => wordsOf(time).trim().replace(/s$/, "");
  return said.filter((price) => {
    // The page may show cents where the words round them off.
    const same = (dollars: number) => Math.abs(dollars - amount(price)) < 1;
    const lasts = LASTS.exec(price)?.[0];
    if (lasts === undefined && offered.some(same)) return false;
    return !prices.some(
      (from) =>
        same(from.cents / 100) && (lasts === undefined || lengthOf(lasts) === lengthOf(from.lasts))
    );
  });
}

const once = (found: readonly (string | null)[]): string[] => [
  ...new Set(found.filter((warning) => warning !== null)),
];

/**
 * What to check in some words about one boat for one day, an idea's or a caption's on its own:
 * what's missing in them, what isn't on record now, and what KOS doesn't say.
 */
export function wordWarnings(
  texts: readonly string[],
  { boatId, day }: Pick<KeptPost, "boatId" | "day">,
  facts: OnRecord
): string[] {
  const percents = allOf(
    facts.offers.map((o) => o.gives),
    PERCENT
  ).map(amount);
  return once([
    ...allOf(texts, TYPED_CODE).map((code) => offerProblem(code, day, facts)),
    ...texts.flatMap(placeholderProblems),
    ...unknownPrices(texts, boatId, facts).map((p) => `Check the price: ${p} isn't on record.`),
    ...allOf(texts, PERCENT).map((p) =>
      percents.includes(amount(p)) ? null : `Check the discount: ${p} isn't on record.`
    ),
    ...allOf(texts, ALL_IN).map((w) => `Remove "${w}".`),
    ...allOf(texts, GRATUITY).map(() => "Remove the mention of gratuity."),
  ]);
}

/**
 * What to check before using an idea, a sentence each. `boats` and `offers` are all there are, not
 * only the ones the model saw. It never stops anyone.
 */
export function ideaWarnings(idea: IdeaContent, facts: OnRecord): string[] {
  const inPost = (post: KeptPost) => [
    ...goneSince(post, facts),
    ...wordWarnings([post.caption], post, facts),
  ];
  if (idea.kind === "POST") return once(inPost(idea));
  const { subject, previewText, heading, body, buttonLabel, sms, posts } = idea;
  const offer = facts.offers.find((o) => o.code === idea.offerCode);
  return once([
    ...goneSince(idea, facts),
    ...wordWarnings([subject, previewText, heading, body, buttonLabel ?? "", sms], idea, facts),
    ...posts.flatMap(inPost),
    textProblem(sms, offer ? offerForEmail(offer, middayUtc(facts.today)) : null),
  ]);
}
