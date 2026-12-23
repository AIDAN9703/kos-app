import type {
  CampaignEmailContent,
  CampaignEmailOffer,
} from "@/features/marketing/lib/campaign-email";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { KOS_CONTACT_PHONE } from "@/features/messaging/templates/draft";
import { offerDayWords } from "@/features/offers/domain/offer-rules";
import { offerSendProblem } from "./campaign-offer";
import { campaignProblem } from "./campaign-rules";

/**
 * The welcome email (rule 14.6): its words, which are the same for everyone, and whether its code
 * works. Pure, and safe in the browser: the email that goes out (the guest.welcome template) and
 * Marketing's preview of it both render welcomeEmailContent.
 */

/** It goes an hour after they sign up, in case they're in the middle of booking, or not at all after 3 days. */
export const WELCOME_AFTER_HOURS = 1;
export const WELCOME_WITHIN_HOURS = 72;

/** The subject, and the line over the message. */
export const WELCOME_SUBJECT = "Welcome to KOS Yachts";

const WELCOME_BODY = `Hi {{first_name}},

Thanks for signing up. Pick a boat, a day and a time, and book it on our website.

Not sure which boat is right? Reply to this email, or call or text ${KOS_CONTACT_PHONE}, and we'll help you choose.

See you on the water,
KOS Yachts`;

/** With an offer the button is "Book with HOLIDAY" (renderCampaignEmail). */
export function welcomeEmailContent(offer: CampaignEmailOffer | null): CampaignEmailContent {
  return {
    previewText: "Pick a boat, a day and a time. We're here if you need a hand.",
    heading: WELCOME_SUBJECT,
    body: WELCOME_BODY,
    imageUrl: null,
    buttonLabel: offer ? null : "See the boats",
    buttonUrl: offer ? null : "https://www.kosyachts.com/boats/search",
    offer,
  };
}

/** What it still needs before it can be turned on: the company's mailing address, in a campaign's words. */
export function welcomeProblem(mailingAddress: string | null): string | null {
  return campaignProblem(
    { subject: WELCOME_SUBJECT, offerId: null, ...welcomeEmailContent(null) },
    mailingAddress
  );
}

/** Why the welcome email goes out without its code today, or null when the code is in it. */
export function welcomeOfferProblem(offer: CampaignOffer, now: Date): string | null {
  if (offer.status === "COMING_UP") {
    return `${offer.code} doesn't start until ${offerDayWords(offer.startsAt, now)}. Until then the welcome email goes without it.`;
  }
  return offerSendProblem(offer, now);
}
