import type {
  CampaignEmailContent,
  CampaignEmailOffer,
} from "@/features/marketing/lib/campaign-email";
import type { CampaignOffer, EmailWords } from "@/features/marketing/marketing.types";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { offerDayWords } from "@/features/offers/domain/offer-rules";
import { offerSendProblem } from "./campaign-offer";
import { ADDRESS_MISSING, contentProblem } from "./campaign-rules";

/**
 * The welcome email (rule 14.6): its words and whether its code works. Pure, and safe in the
 * browser: the email that goes out (the guest.welcome template) and Marketing's preview of it both
 * render welcomeEmailContent.
 */

/** It goes an hour after they sign up, in case they're in the middle of booking, or not at all after 3 days. */
export const WELCOME_AFTER_HOURS = 1;
export const WELCOME_WITHIN_HOURS = 72;

/** Its words until the team changes them, and what Restore default puts back. */
export const WELCOME_WORDS: EmailWords = {
  subject: "Welcome to KOS Yachts",
  previewText: "Pick a boat, a day and a time. We're here if you need a hand.",
  heading: "Welcome to KOS Yachts",
  body: `Hi {{first_name}},

Thanks for signing up. Pick a boat, a day and a time, and book it on our website.

Not sure which boat is right? Reply to this email, or call or text ${KOS_CONTACT_PHONE}, and we'll help you choose.

See you on the water,
KOS Yachts`,
  imageUrl: null,
  buttonLabel: null,
  buttonUrl: null,
};

/** The button when none is typed. With an offer it's "Book with HOLIDAY" (offerButton). */
export const WELCOME_BUTTON = {
  label: "See the boats",
  url: "https://www.kosyachts.com/boats/search",
};

/** A cleared image, button or link is "" while it's typed, and null once it's saved. */
export const sameWords = (a: EmailWords, b: EmailWords): boolean =>
  (Object.keys(WELCOME_WORDS) as (keyof EmailWords)[]).every(
    (key) => (a[key] || null) === (b[key] || null)
  );

export function welcomeEmailContent(
  { subject: _subject, ...words }: EmailWords,
  offer: CampaignEmailOffer | null
): CampaignEmailContent {
  if (offer || words.buttonLabel?.trim() || words.buttonUrl?.trim()) return { ...words, offer };
  return { ...words, buttonLabel: WELCOME_BUTTON.label, buttonUrl: WELCOME_BUTTON.url, offer };
}

/** The first thing missing in its words, as a campaign says it, or null. */
export function welcomeWordsProblem(words: EmailWords): string | null {
  return contentProblem({
    subject: words.subject,
    offerId: null,
    ...welcomeEmailContent(words, null),
  });
}

/** What it still needs before it can be turned on: the company's mailing address, or its words. */
export function welcomeProblem(words: EmailWords, mailingAddress: string | null): string | null {
  return mailingAddress?.trim() ? welcomeWordsProblem(words) : ADDRESS_MISSING;
}

/** Why the welcome email goes out without its code today, or null when the code is in it. */
export function welcomeOfferProblem(offer: CampaignOffer, now: Date): string | null {
  if (offer.status === "COMING_UP") {
    return `${offer.code} starts on ${offerDayWords(offer.startsAt, now)}. Until then, the welcome email is sent without it.`;
  }
  return offerSendProblem(offer, now);
}
