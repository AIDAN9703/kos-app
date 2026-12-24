import { tool } from "ai";
import { z } from "zod";
import { campaignDate } from "@/features/marketing/components/screen-words";
import { clicksCounted, shareWords } from "@/features/marketing/domain/campaign-results";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import { listLabel } from "@/features/marketing/domain/lists";
import { getCampaignsPage } from "@/features/marketing/marketing.data";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import {
  ELIGIBILITY,
  OFFERS_PATH,
  STATUS_CHIP,
} from "@/features/offers/components/admin/offer-words";
import { offerDayWords, offerGives } from "@/features/offers/domain/offer-rules";
import type { OfferListItem } from "@/features/offers/offer.types";
import { getOffersPage } from "@/features/offers/offers.data";

/**
 * What the agent reads of Marketing: the Campaigns and Offers lists, through their own doors.
 * Each names the fields it gives, so a new one on the page never reaches the agent by itself.
 * No money and no people.
 */

const CAMPAIGN_STATUS: Record<CampaignListItem["status"], string> = {
  DRAFT: "Draft",
  SCHEDULED: "Scheduled",
  SENT: "Sent",
};

function campaignRow(c: CampaignListItem, now: Date) {
  const { day, note } = campaignDate(c, now);
  const r = c.results;
  const counted = r !== null && clicksCounted(r);
  return {
    campaign: campaignLabel(c),
    link: `/admin/marketing/campaigns/${c.id}`,
    status: c.failedSend ? "Not sent" : CAMPAIGN_STATUS[c.status],
    date: note ? `${day}, ${note}` : day,
    audience: listLabel(c.audience),
    offerCode: c.offerCode,
    recipients: c.recipientCount,
    delivered: r?.delivered ?? null,
    openRate: counted ? shareWords(r.opened, r.delivered) : null,
    clickRate: counted ? shareWords(r.clicked, r.delivered) : null,
    unsubscribed: r?.unsubscribed ?? null,
  };
}

const offerRow = (o: OfferListItem, now: Date) => ({
  code: o.code,
  link: `${OFFERS_PATH}/${o.id}`,
  gives: offerGives(o),
  whoMayUseIt: ELIGIBILITY[o.openTo],
  status: STATUS_CHIP[o.status].label,
  starts: offerDayWords(o.startsAt, now),
  bookBy: o.endsAt && offerDayWords(o.endsAt, now),
  redemptions: o.used,
  redemptionLimit: o.maxUses,
  bookings: o.booked,
});

export const marketingTools = {
  campaign_results: tool({
    description:
      "Email campaigns with their results, the last changed first: status, date, audience, offer code, people it reached, open and click rates, and unsubscribes. A null rate isn't counted for that campaign. For the bookings an offer code brought, use list_offers.",
    inputSchema: z.object({
      status: z.enum(["DRAFT", "SCHEDULED", "SENT"]).optional().describe("Omit for all"),
      limit: z.number().int().min(1).max(30).default(10),
    }),
    execute: async ({ status, limit }) => {
      const { campaigns } = await getCampaignsPage();
      const matching = campaigns.filter((c) => !status || c.status === status);
      const now = new Date();
      return {
        totalMatching: matching.length,
        campaigns: matching.slice(0, limit).map((c) => campaignRow(c, now)),
      };
    },
  }),

  list_offers: tool({
    description:
      "Offers (promo codes), the newest first: what each gives, who may use it, its dates and status, its redemptions (every trip that has it, quotes and requests included, except lost and cancelled ones) and its bookings (only the trips that are reserved or further).",
    inputSchema: z.object({
      activeOnly: z.boolean().default(false),
      limit: z.number().int().min(1).max(50).default(20),
    }),
    execute: async ({ activeOnly, limit }) => {
      const { offers } = await getOffersPage();
      const matching = offers.filter((o) => !activeOnly || o.status === "LIVE");
      const now = new Date();
      return {
        totalMatching: matching.length,
        offers: matching.slice(0, limit).map((o) => offerRow(o, now)),
      };
    },
  }),
};
