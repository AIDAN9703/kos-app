import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import type { Campaign, CampaignFields } from "@/features/marketing/marketing.types";
import { offerForEmail } from "./campaign-offer";

/**
 * What the person pressing Send had in front of them. It goes with the send, which is refused
 * unless the saved campaign still says exactly that: the page may be old, and someone else may
 * have changed the list, the words or the offer since. Pure.
 */
export interface ReviewedCampaign {
  fields: CampaignFields;
  /** The offer as its email shows it. */
  offer: CampaignEmailOffer | null;
}

/** Of a campaign, only what the team edits. */
export function fieldsOf(c: CampaignFields): CampaignFields {
  return {
    name: c.name,
    subject: c.subject,
    previewText: c.previewText,
    heading: c.heading,
    body: c.body,
    imageUrl: c.imageUrl,
    buttonLabel: c.buttonLabel,
    buttonUrl: c.buttonUrl,
    audience: c.audience,
    offerId: c.offerId,
    textBody: c.textBody,
  };
}

/** The saved campaign as its Send dialog would show it now. */
export function reviewOf(c: CampaignFields & Pick<Campaign, "offer">, now: Date): ReviewedCampaign {
  return { fields: fieldsOf(c), offer: c.offer && offerForEmail(c.offer, now) };
}

export const CHANGED_SINCE = "This campaign changed since you opened it. Reload the page.";

/** Whether the saved campaign is still what they saw. */
export function isAsReviewed(
  c: CampaignFields & Pick<Campaign, "offer">,
  seen: ReviewedCampaign,
  now: Date
): boolean {
  const saved = reviewOf(c, now);
  const fields = Object.keys(saved.fields) as (keyof CampaignFields)[];
  return (
    fields.every((key) => saved.fields[key] === seen.fields[key]) &&
    saved.offer?.code === seen.offer?.code &&
    saved.offer?.gives === seen.offer?.gives &&
    saved.offer?.bookBy === seen.offer?.bookBy
  );
}
