import { describe, expect, it } from "vitest";
import type { MarketingBoat } from "@/features/boats/boat.types";
import { CAPTION_MAX, POST_TITLE_MAX } from "../marketing.validation";
import type { StudioFacts, StudioOffer } from "../studio.types";
import {
  ideaContentSchema,
  type EmailIdea,
  type ModelEmail,
  type ModelPost,
  type PostIdea,
} from "../studio.validation";
import { TEXT_BODY_MAX } from "./campaign-text";
import {
  cleanCaption,
  cleanIdeas,
  cutAtWord,
  ideaWarnings,
  openDay,
  splitHashtags,
} from "./studio-clean";

/** What Idea Studio keeps of the model's answer, and what it says to check. */

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const boat = (n: number, name: string): MarketingBoat => ({
  id: uuid(n),
  name,
  category: "YACHT",
  make: null,
  model: null,
  lengthFt: 55,
  capacity: 12,
  location: "Miami Beach",
  regionId: "miami",
  from: { cents: 125_000, lasts: "4 hours" },
  features: [],
  description: null,
  imageUrl: `https://example.com/${n}.jpg`,
  gallery: [],
  listedAt: new Date("2026-01-01T00:00:00Z"),
});
const HOLIDAY: StudioOffer = {
  id: uuid(100),
  code: "HOLIDAY",
  gives: "10% off the charter",
  openTo: "ANYONE",
  startsAt: new Date("2026-12-01T05:00:00Z"),
  // Its last day is Mon, Jan 4.
  endsAt: new Date("2027-01-05T04:59:59Z"),
  booked: 3,
};
const SPRING: StudioOffer = { ...HOLIDAY, id: uuid(101), code: "SPRING", endsAt: null };

// A Thursday.
const TODAY = "2026-12-24";
const facts: StudioFacts = {
  today: TODAY,
  keyDates: [],
  voice: { voice: "", avoid: "", samples: [], hashtags: [] },
  regions: [],
  boats: [boat(1, "Marlin"), boat(2, "Pelican")],
  offers: [HOLIDAY, SPRING],
  campaigns: [],
  posts: [],
  takenDays: ["2026-12-28"],
};

const modelPost = (over: Partial<ModelPost> = {}): ModelPost => ({
  title: "Sunset on the bay",
  format: "REEL",
  channels: ["INSTAGRAM"],
  day: "2026-12-30",
  minutes: 1080,
  caption: "Golden hour on the bay.",
  hashtags: ["miami"],
  visual: "Wide shot from the bow.",
  boat: "B1",
  offerCode: null,
  ...over,
});
const modelEmail = (over: Partial<ModelEmail> = {}): ModelEmail => ({
  title: "January on the water",
  angle: "For past guests, before the season fills.",
  subject: "January is open",
  previewText: "Pick a day.",
  heading: "January on the water",
  body: "Hi {{first_name}},\n\nJanuary is quiet and warm.",
  buttonLabel: "See this boat",
  day: "2026-12-29",
  sms: "January days are open.",
  boat: "B2",
  offerCode: null,
  posts: [],
  ...over,
});

const POSTS = { kind: "POST", channels: ["INSTAGRAM"], boatId: null, offerId: null } as const;
const EMAILS = { ...POSTS, kind: "EMAIL", channels: [] } as const;
type Picked = Parameters<typeof cleanIdeas>[2];
const postFrom = (
  over: Partial<ModelPost>,
  brief: Picked = { ...POSTS, channels: ["INSTAGRAM"] }
) => cleanIdeas([modelPost(over)], facts, brief)[0] as PostIdea;
const emailFrom = (over: Partial<ModelEmail>, brief: Picked = { ...EMAILS, channels: [] }) =>
  cleanIdeas([modelEmail(over)], facts, brief)[0] as EmailIdea;

describe("cleanIdeas", () => {
  it("keeps a good post with the boat's own facts, and its hashtags at the end", () => {
    expect(postFrom({ offerCode: " holiday" })).toEqual({
      kind: "POST",
      title: "Sunset on the bay",
      format: "REEL",
      channels: ["INSTAGRAM"],
      day: "2026-12-30",
      minutes: 1080,
      caption: "Golden hour on the bay.\n\n#miami",
      visual: "Wide shot from the bow.",
      boatId: uuid(1),
      boatName: "Marlin",
      imageUrl: "https://example.com/1.jpg",
      offerCode: "HOLIDAY",
    });
  });

  it("drops a boat, a code, a channel and a day it wasn't given", () => {
    const post = postFrom({
      boat: "B9",
      offerCode: "FREEBOAT",
      channels: ["TIKTOK"],
      day: "2026-02-30",
      minutes: 9000,
    });
    expect(post).toMatchObject({ boatId: null, boatName: null, imageUrl: null, offerCode: null });
    expect(post).toMatchObject({ channels: ["INSTAGRAM"], day: null, minutes: null });
    // Too far ahead to be meant.
    expect(postFrom({ day: "2031-01-01" }).day).toBeNull();
  });

  it("keeps a day months ahead, when the brief is for one", () => {
    expect(postFrom({ day: "2027-04-20" }).day).toBe("2027-04-20");
  });

  it("falls back to the boat and the offer the brief named", () => {
    expect(postFrom({ boat: "B9" }, { ...POSTS, channels: [], boatId: uuid(2) }).boatName).toBe(
      "Pelican"
    );
    const email = emailFrom(
      { offerCode: "HOLIDAY" },
      { ...EMAILS, channels: [], offerId: SPRING.id }
    );
    expect(email).toMatchObject({ offerId: SPRING.id, offerCode: "SPRING", buttonLabel: null });
  });

  it("moves a taken or past day to the next free one, and never puts two on one day", () => {
    const days = cleanIdeas(
      [
        modelPost({ day: "2026-12-28" }),
        modelPost({ day: "2026-12-29" }),
        modelPost({ day: "2026-11-01" }),
        modelPost({ day: null }),
      ],
      facts,
      { ...POSTS, channels: [] }
    ).map((idea) => idea.day);
    expect(days).toEqual(["2026-12-29", "2026-12-30", "2026-12-25", null]);
  });

  it("sends an email on a weekday, with its posts on days of their own", () => {
    const email = emailFrom({
      // A Saturday; the Monday after it is taken.
      day: "2026-12-26",
      posts: [modelPost({ day: "2026-12-29" }), modelPost({ day: "2026-12-29" })],
    });
    expect(email.day).toBe("2026-12-29");
    expect(email.posts.map((p) => p.day)).toEqual(["2026-12-30", "2026-12-31"]);
  });

  it("puts a time on its half hour", () => {
    expect(postFrom({ minutes: 1094 }).minutes).toBe(1080);
    expect(postFrom({ minutes: 1435 }).minutes).toBeNull();
  });

  it("takes out web addresses, and long dashes", () => {
    const { caption } = postFrom({
      hashtags: [],
      caption:
        "The bay — at its best—and yours.\n– Book at kosyachts.com/boats. See [the boat](https://example.com/x), or write robin@example.com.\nFrom 4–8 PM, Miami–Bimini.",
    });
    expect(caption).toBe(
      "The bay, at its best, and yours.\nBook. See the boat, or write.\nFrom 4 to 8 PM, Miami-Bimini."
    );
  });

  it("takes out a short link, and leaves words that only look like one", () => {
    const caption = "Out on the bay.To book, see wa.me/13055550142 or lnk.to/boats.";
    expect(postFrom({ hashtags: [], caption }).caption).toBe("Out on the bay.To book, see or.");
  });

  it("cleans hashtags, the team's own first, and takes them out of the words", () => {
    const { caption } = cleanIdeas(
      [
        modelPost({
          caption: "Out on the bay. #sunset #MIAMI",
          hashtags: ["#Miami", "boat days!", "2027", "yachts", "sandbar", "extra"],
        }),
      ],
      { ...facts, voice: { ...facts.voice, hashtags: ["kosyachts"] } },
      { ...POSTS, channels: [] }
    )[0] as PostIdea;
    expect(caption).toBe("Out on the bay.\n\n#kosyachts #Miami #boatdays #yachts #sandbar");
  });

  it("cuts what's too long at a word, so it can always be kept", () => {
    const long = "word ".repeat(5000);
    const post = postFrom({ title: long, caption: long, visual: long });
    expect(post.title.length).toBeLessThanOrEqual(POST_TITLE_MAX);
    expect(post.title.endsWith("word")).toBe(true);
    expect(post.caption.length).toBeLessThanOrEqual(CAPTION_MAX);
    expect(post.caption.endsWith("word\n\n#miami")).toBe(true);
    const email = emailFrom({
      title: long,
      angle: long,
      subject: long,
      previewText: long,
      heading: long,
      body: long,
      buttonLabel: long,
      sms: long,
      posts: [modelPost({ caption: long }), modelPost(), modelPost()],
    });
    expect(email.sms.length).toBeLessThanOrEqual(TEXT_BODY_MAX);
    expect(email.posts).toHaveLength(2);
    for (const idea of [post, email]) expect(ideaContentSchema.safeParse(idea).success).toBe(true);
  });

  it("keeps an SMS in plain letters, without the STOP line KOS adds", () => {
    expect(emailFrom({ sms: "January’s quiet… Reply STOP to opt out." }).sms).toBe(
      "January's quiet..."
    );
  });

  it("leaves out an idea with no words, and more than were asked for", () => {
    const answer = [modelPost({ caption: "#only #hashtags" }), ...Array(6).fill(modelPost())];
    expect(cleanIdeas(answer, facts, { ...POSTS, channels: [] })).toHaveLength(4);
    expect(cleanIdeas([modelEmail({ body: " " })], facts, { ...EMAILS, channels: [] })).toEqual([]);
  });
});

describe("a caption", () => {
  it("is its words and its hashtags, both ways", () => {
    const caption = cleanCaption({ caption: "Out on the bay.", hashtags: ["miami"] }, ["kos"]);
    expect(caption).toBe("Out on the bay.\n\n#kos #miami");
    expect(splitHashtags(caption)).toEqual({
      words: "Out on the bay.",
      hashtags: ["kos", "miami"],
    });
    expect(splitHashtags("Meet us at slip #4 today.").hashtags).toEqual([]);
    expect(cleanCaption({ caption: " ", hashtags: ["miami"] }, [])).toBe("");
  });
});

describe("cutAtWord", () => {
  it("never ends inside a word, unless it's all one", () => {
    expect(cutAtWord("one two three", 9)).toBe("one two");
    expect(cutAtWord("one two three", 7)).toBe("one two");
    expect(cutAtWord("abcdefgh", 3)).toBe("abc");
  });
});

describe("openDay", () => {
  const open = (day: string | null, weekdaysOnly = false) =>
    openDay(day, { today: TODAY, taken: new Set(["2026-12-25"]), weekdaysOnly });

  it("keeps a free day, today included, and starts tomorrow without one", () => {
    expect(open(TODAY)).toBe(TODAY);
    expect(open(null)).toBe("2026-12-26");
    expect(open("2026-12-01")).toBe("2026-12-26");
    expect(open("2026-12-01", true)).toBe("2026-12-28");
  });
});

describe("ideaWarnings", () => {
  const post = (over: Partial<PostIdea>): PostIdea => ({ ...postFrom({}), ...over });
  const email = (over: Partial<EmailIdea>): EmailIdea => ({ ...emailFrom({}), ...over });

  it("says nothing of an idea with only what's on record", () => {
    const caption = "Marlin, from $1,250 for 4 hours. Code HOLIDAY takes 10% off.";
    expect(ideaWarnings(post({ caption, offerCode: "HOLIDAY" }), facts)).toEqual([]);
  });

  it("finds a gap, and a price or a discount that isn't on record", () => {
    const caption = "From $999 for [add the hours]. Take 25% off, or 25 percent, with code SUMMER.";
    expect(ideaWarnings(post({ caption }), facts)).toEqual([
      "SUMMER isn't an active offer.",
      "Replace the placeholder [add the hours].",
      "Check the price: $999 isn't on record.",
      "Check the discount: 25% isn't on record.",
      "Check the discount: 25 percent isn't on record.",
    ]);
  });

  describe("a price", () => {
    const pelican = { ...boat(2, "Pelican"), from: { cents: 240_000, lasts: "4 hours" } };
    const fleet = { ...facts, boats: [boat(1, "Marlin"), pelican] };
    const wrong = (price: string) => [`Check the price: ${price} isn't on record.`];

    it.each([
      ["From $2,400.", wrong("$2,400")],
      ["From $1,250 for 8 hours.", wrong("$1,250 for 8 hours")],
      ["From $1,250 for 4 hours, or $1.25k for 12 guests.", []],
      ["From $1,250. Pelican, from $2,400 for 4 hours.", []],
      ["From $1,250 for 4 hour charters.", []],
      ["From $1.25 k.", []],
    ])("is the idea's own boat's, or one's it names: %j", (caption, warnings) => {
      expect(ideaWarnings(post({ caption }), fleet)).toEqual(warnings);
    });

    it("is any boat's when the idea is about none", () => {
      const about = (caption: string) =>
        ideaWarnings(post({ caption, boatId: null, boatName: null }), fleet);
      expect(about("From $2,400 for 4 hours.")).toEqual([]);
      expect(about("Marlin, from $2,400.")).toEqual(wrong("$2,400"));
    });

    it("is held to each post's own boat in an email", () => {
      const caption = "From $1,250 for 4 hours.";
      const posts = [post({ caption }), post({ caption, boatId: uuid(2), boatName: "Pelican" })];
      expect(ideaWarnings(email({ body: "From $2,400.", posts }), fleet)).toEqual(
        wrong("$1,250 for 4 hours")
      );
    });
  });

  it("finds what KOS doesn't say, in an email's posts too", () => {
    const words = email({
      body: "All-inclusive, gratuity aside.",
      posts: [post({ caption: "An all-in price." })],
    });
    expect(ideaWarnings(words, facts)).toEqual([
      'Remove "All-inclusive".',
      "Remove the mention of gratuity.",
      'Remove "all-in".',
    ]);
  });

  it("holds the SMS to what carriers take", () => {
    expect(ideaWarnings(email({ sms: "Champagne at sunset." }), facts)).toEqual([
      'Remove "Champagne". Carriers block text messages that mention alcohol.',
    ]);
    // On a post it's fine.
    expect(ideaWarnings(post({ caption: "Champagne at sunset." }), facts)).toEqual([]);
  });

  it("finds an offer that starts after the idea's day", () => {
    const soon = { ...SPRING, startsAt: new Date("2027-01-10T05:00:00Z") };
    const on = (day: string | null, over: Partial<PostIdea> = { offerCode: "SPRING" }) =>
      ideaWarnings(post({ day, ...over }), { ...facts, offers: [soon] });
    const warning = ["SPRING starts on Jan 10, after this date."];
    expect(on("2027-01-09")).toEqual(warning);
    expect(on("2027-01-09", { caption: "Use code SPRING." })).toEqual(warning);
    expect(on("2027-01-10")).toEqual([]);
    expect(on(null)).toEqual([]);
  });

  it("finds an offer that ended, or ends before the idea's day, and a boat that's gone", () => {
    expect(ideaWarnings(post({ offerCode: "OVER" }), facts)).toEqual([
      "OVER isn't an active offer.",
    ]);
    expect(ideaWarnings(post({ offerCode: "HOLIDAY", day: "2027-01-05" }), facts)).toEqual([
      "HOLIDAY ends on Jan 4, before this date.",
    ]);
    expect(ideaWarnings(post({ offerCode: "HOLIDAY", day: "2027-01-04" }), facts)).toEqual([]);
    expect(ideaWarnings(post({}), { ...facts, boats: [] })).toEqual([
      "Marlin is no longer listed.",
    ]);
  });
});
