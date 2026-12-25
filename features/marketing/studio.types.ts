/** Shapes Idea Studio shows and passes around. Client-safe. */

import type { MarketingBoat } from "@/features/boats/boat.types";
import type { RegionChoice } from "@/features/settings/settings.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { OfferOpenTo, SocialChannel } from "@/shared/domain/values";
import type { KeyDate } from "./domain/key-dates";
import type { BrandVoice, IdeaContent } from "./studio.validation";

/** One idea as its card shows it. */
export interface Idea {
  id: string;
  content: IdeaContent;
  /** What to check before using it: a gap left in it, a price that isn't on record. */
  warnings: string[];
  savedAt: Date | null;
  createdAt: Date;
  /** The draft made from it, while it exists. */
  campaignId: string | null;
  /** The post made from it, while it exists, and the calendar month it's on ("2027-01"). */
  post: { id: string; month: string } | null;
}

/** One press of Generate. */
export interface IdeaRun {
  runId: string;
  /** What it was about: "Sunset cruises". */
  topic: string;
  createdAt: Date;
  ideas: Idea[];
}

/** What the route answers: what was asked for, or one sentence for the person. */
export type StudioResult<T> =
  | ({ ok: true } & T)
  | { ok: false; message: string; fieldErrors?: Record<string, string[]> };
export type RunResult = StudioResult<{ run: IdeaRun }>;
export type ReviseResult = StudioResult<{ idea: Idea }>;
/** `warnings`: what to check in it before it's used, as on an idea's card. */
export type CaptionResult = StudioResult<{ caption: string; warnings: string[] }>;

/** An offer a brief can name: one that can go in an email today. */
export interface StudioOffer {
  id: string;
  code: string;
  /** "10% off the charter" */
  gives: string;
  openTo: OfferOpenTo;
  startsAt: Date;
  endsAt: Date | null;
  /** Trips booked with it. */
  booked: number;
}

/** An active boat's photos, its main one first. */
export interface FleetPhotos {
  boatId: string;
  name: string;
  photos: string[];
}

/** Everything the page opens with. */
export interface StudioPage {
  /** False without an ANTHROPIC_API_KEY. */
  ready: boolean;
  boats: Pick<MarketingBoat, "id" | "name" | "lengthFt" | "capacity" | "imageUrl">[];
  offers: StudioOffer[];
  keyDates: KeyDate[];
  voice: BrandVoice;
  /** False while the voice is the one in the code. */
  voiceSaved: boolean;
  /** SMS can go with a campaign (offerTextsAvailable): an email idea shows its SMS. */
  sms: boolean;
  /** The viewer's last five runs, newest first. */
  recent: IdeaRun[];
  /** The team's saved ideas, newest first. */
  saved: Idea[];
}

/**
 * All the model ever gets to know: public boat facts, offers, KOS's own campaigns and posts, and
 * counts. Never a guest, a lead, a trip, an owner, or money beyond a boat's public price.
 */
export interface StudioFacts {
  today: LocalDate;
  keyDates: KeyDate[];
  voice: BrandVoice;
  /** Where KOS has active boats, with the months they go out. */
  regions: RegionChoice[];
  /** In the order they're numbered: B1, B2… */
  boats: MarketingBoat[];
  offers: StudioOffer[];
  campaigns: {
    day: LocalDate;
    subject: string;
    heading: string;
    /** The start of its body. */
    body: string;
    offerCode: string | null;
    /** "43% opened, 8% clicked"; null while nobody counts them. */
    results: string | null;
  }[];
  posts: {
    day: LocalDate;
    title: string;
    channels: SocialChannel[];
    published: boolean;
    caption: string;
  }[];
  /** Days with a post or a campaign, so a new idea lands on a free one. */
  takenDays: LocalDate[];
}
