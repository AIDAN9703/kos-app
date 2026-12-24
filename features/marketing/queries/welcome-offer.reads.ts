import type { Queryable } from "@/database/client";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { offerForEmail, toCampaignOffer } from "../domain/campaign-offer";
import { welcomeOfferProblem } from "../domain/welcome-email";
import type { CampaignEmailOffer } from "../lib/campaign-email";

/**
 * The welcome email's offer as the email shows it, or null when none is picked or its code
 * wouldn't work today: then the email goes without it (rule 14.6).
 */
export async function workingWelcomeOffer(
  q: Queryable,
  offerId: string | null,
  now: Date
): Promise<CampaignEmailOffer | null> {
  const found = offerId === null ? null : await getOfferSummary(q, offerId, now);
  if (!found) return null;
  const offer = toCampaignOffer(found);
  return welcomeOfferProblem(offer, now) ? null : offerForEmail(offer, now);
}
