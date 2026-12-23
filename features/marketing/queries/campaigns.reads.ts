import { and, asc, desc, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { events, marketingCampaigns, users } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { CampaignSender } from "../domain/campaign-words";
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

/**
 * Scheduled campaigns whose time has passed, with the broadcast Resend made:
 * the hourly job asks Resend what became of each. Oldest first.
 */
export async function scheduledCampaignsDue(
  q: Queryable,
  now: Date,
  limit: number
): Promise<{ id: string; resendBroadcastId: string; scheduledAt: Date | null }[]> {
  return q
    .select({
      id: marketingCampaigns.id,
      resendBroadcastId: sql<string>`${marketingCampaigns.resendBroadcastId}`,
      scheduledAt: marketingCampaigns.scheduledAt,
    })
    .from(marketingCampaigns)
    .where(
      and(
        eq(marketingCampaigns.status, "SCHEDULED"),
        isNotNull(marketingCampaigns.resendBroadcastId),
        lte(marketingCampaigns.scheduledAt, now)
      )
    )
    .orderBy(asc(marketingCampaigns.scheduledAt), asc(marketingCampaigns.id))
    .limit(Math.max(1, limit));
}

/**
 * Who last sent or scheduled this campaign, from the history log (events
 * carry the campaign's id in data; there is no column for it). Null when the
 * log has none: a campaign sent before the log was kept.
 */
export async function campaignSender(
  q: Queryable,
  campaignId: string
): Promise<CampaignSender | null> {
  const [row] = await q
    .select({ type: events.type, at: events.createdAt, name: users.name, email: users.email })
    .from(events)
    .leftJoin(users, eq(users.id, events.subjectUserId))
    .where(
      and(
        inArray(events.type, [EVENT_TYPES.CAMPAIGN_SENT, EVENT_TYPES.CAMPAIGN_SCHEDULED]),
        sql`${events.data} ->> 'campaignId' = ${campaignId}`
      )
    )
    .orderBy(desc(events.createdAt), desc(events.id))
    .limit(1);
  if (!row) return null;
  return {
    how: row.type === EVENT_TYPES.CAMPAIGN_SCHEDULED ? "scheduled" : "sent",
    name: row.name?.trim() || row.email || null,
    at: row.at,
  };
}
