import { desc, eq } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { marketingCampaigns } from "@/database/schema";
import type { Campaign, CampaignListItem } from "../marketing.types";

/** Marketing campaigns: written in admin, sent as Resend broadcasts. */

const listColumns = {
  id: marketingCampaigns.id,
  name: marketingCampaigns.name,
  subject: marketingCampaigns.subject,
  audience: marketingCampaigns.audience,
  status: marketingCampaigns.status,
  scheduledAt: marketingCampaigns.scheduledAt,
  sentAt: marketingCampaigns.sentAt,
  recipientCount: marketingCampaigns.recipientCount,
  updatedAt: marketingCampaigns.updatedAt,
};

/** Every campaign, most recently changed first. */
export async function listCampaigns(q: Queryable): Promise<CampaignListItem[]> {
  return q.select(listColumns).from(marketingCampaigns).orderBy(desc(marketingCampaigns.updatedAt));
}

export async function getCampaign(q: Queryable, id: string): Promise<Campaign | null> {
  const [row] = await q
    .select({
      ...listColumns,
      previewText: marketingCampaigns.previewText,
      heading: marketingCampaigns.heading,
      body: marketingCampaigns.body,
      imageUrl: marketingCampaigns.imageUrl,
      buttonLabel: marketingCampaigns.buttonLabel,
      buttonUrl: marketingCampaigns.buttonUrl,
      resendBroadcastId: marketingCampaigns.resendBroadcastId,
    })
    .from(marketingCampaigns)
    .where(eq(marketingCampaigns.id, id))
    .limit(1);
  return row ?? null;
}
