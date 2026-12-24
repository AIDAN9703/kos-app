import type { RegionId } from "@/shared/domain/values";

/**
 * What Idea Studio may say about the company, where and when it charters, and how it sounds until
 * the team writes a voice of its own. Pure.
 */

export const BRAND_FACTS = `KOS Yachts is a yacht charter company. Guests choose a boat, a day and a time, and book on kosyachts.com.
Approved facts, the only ones you may state about the company:
- Every charter is crewed, with a licensed captain.
- The team replies to requests within 24 hours.
- Accounts: Instagram kosyachts, TikTok @kosyachts, YouTube @Kosyachts.
Kinds of charter: day charters, term charters, fishing, water sports, sand bar, special events.
Common occasions: sunset cruises, bachelor and bachelorette parties, birthdays, anniversaries, weddings, corporate events, large groups.`;

/** When each region's boats go out, first and last month (1 to 12). A boat is promoted in its season. */
export const REGION_SEASONS: Record<RegionId, { name: string; from: number; to: number }> = {
  miami: { name: "Miami", from: 1, to: 12 },
  chicago: { name: "Chicago", from: 5, to: 9 },
  connecticut: { name: "Connecticut", from: 5, to: 10 },
  greece: { name: "Greece", from: 5, to: 10 },
};

export function inSeason(region: RegionId, month: number): boolean {
  const { from, to } = REGION_SEASONS[region];
  return month >= from && month <= to;
}

/** What an idea can be about, in the order they're offered. */
export const IDEA_THEMES = [
  "Day charters",
  "Sunset cruises",
  "Bachelor and bachelorette",
  "Birthdays",
  "Anniversaries",
  "Weddings",
  "Corporate events",
  "Large groups",
  "Fishing",
  "Water sports",
  "Sand bar",
  "Term charters",
] as const;

/** The voice Idea Studio starts with, until the team saves its own (app_setting.brand_voice). */
export const DEFAULT_VOICE = {
  voice:
    "Calm, warm and sure of itself, like a good captain. Short sentences and concrete details: the boat, the place, the hour, the light. We invite, we don't push. A little dry humor is fine.",
  avoid:
    "Hype, puns about sailing, long lists of adjectives, the word luxury, and anything that sounds like a discount store.",
  samples: [
    "Twelve friends. One anchor. Nowhere to be until sunset.",
    "The best table in Miami moves at eight knots.",
    "Bring the playlist and the people. We'll bring the boat, the captain and the good side of the sunset.",
  ],
  hashtags: [] as string[],
};
