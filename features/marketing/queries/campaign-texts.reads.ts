import { and, asc, count, eq, isNotNull, isNull, lte, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { customers, events, marketingCampaigns, messages } from "@/database/schema";
import type { TemplateName } from "@/features/messaging/templates";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { RULES } from "@/shared/domain/policy";
import type { CampaignTextResults } from "../marketing.types";
import { AUDIENCE_ALL } from "../domain/lists";
import { tenDigits, textableSql } from "./textable-sql";

/** The texts that go with campaigns (rule 14.9): who gets one, which are due, and what became of them. */

const c = customers;
const digits = sql<string>`${tenDigits(sql`${c.marketingSmsConsentPhone}`)}`;
const TEXTS_ON: TemplateName = "guest.offer_texts_on";

const inAudience = (audience: string): SQL | undefined =>
  audience === AUDIENCE_ALL ? undefined : eq(c.source, audience);

/** How many phones a campaign's text reaches, by audience (customer.source) and in all. */
export async function textableSizes(
  q: Queryable
): Promise<{ all: number; bySource: Record<string, number> }> {
  const rows = await q
    .select({ source: c.source, n: count() })
    .from(c)
    .where(textableSql())
    .groupBy(c.source);
  const bySource = Object.fromEntries(rows.map((r) => [r.source, Number(r.n)]));
  // Two guests can share a phone, on two lists: it gets one text.
  const [all] = await q
    .select({ n: sql<number>`count(DISTINCT ${digits})`.mapWith(Number) })
    .from(c)
    .where(textableSql());
  return { all: all?.n ?? 0, bySource };
}

export async function countTextable(q: Queryable, audience: string): Promise<number> {
  const [row] = await q
    .select({ n: sql<number>`count(DISTINCT ${digits})`.mapWith(Number) })
    .from(c)
    .where(and(textableSql(), inAudience(audience)));
  return row?.n ?? 0;
}

/** Someone to text now, at the number they said yes for. */
export interface TextRecipient {
  customerId: string;
  name: string;
  phone: string;
  digits: string;
}

const recipient = {
  customerId: c.id,
  name: c.name,
  phone: sql<string>`${c.marketingSmsConsentPhone}`,
  digits,
};

/**
 * The next people a campaign's text goes to: in its audience, and neither they nor their number
 * tried yet. One that Twilio turned away without taking it is tried again, at the same number: a
 * person has one text of a campaign (message_campaign_customer_idx).
 */
export async function nextToText(
  q: Queryable,
  campaign: { id: string; audience: string },
  limit: number
): Promise<TextRecipient[]> {
  return q
    .selectDistinctOn([digits], recipient)
    .from(c)
    .where(
      and(
        textableSql(),
        inAudience(campaign.audience),
        sql`NOT EXISTS (SELECT 1 FROM ${messages} mt_m WHERE mt_m.campaign_id = ${campaign.id}
          AND (mt_m.customer_id = "customer"."id" OR mt_m.dedupe_key = ${campaignTextKey(campaign.id, "")} || ${digits})
          AND NOT (mt_m.status = 'FAILED' AND mt_m.attempts < ${RULES.messageRetryLimit}
            AND mt_m.dedupe_key = ${campaignTextKey(campaign.id, "")} || ${digits}))`
      )
    )
    .orderBy(digits, asc(c.createdAt), asc(c.id))
    .limit(limit);
}

/** One text per phone and campaign, whatever name or address the number is under. */
export const campaignTextKey = (campaignId: string, phoneDigits: string) =>
  `campaign_text:${campaignId}:${phoneDigits}`;

/** Its key is the phone alone: a stranger's number typed into a form over and over gets one text, ever. */
export const textsOnKey = (phoneDigits: string) => `offer_texts_on:${phoneDigits}`;

/** People who said yes to offers by text and haven't had the text that says so. */
export async function peopleToConfirm(q: Queryable, limit: number): Promise<TextRecipient[]> {
  return q
    .selectDistinctOn([digits], recipient)
    .from(c)
    .where(
      and(
        textableSql(),
        sql`NOT EXISTS (SELECT 1 FROM ${messages} mt_m WHERE mt_m.template = ${TEXTS_ON}
          AND mt_m.dedupe_key = ${textsOnKey("")} || ${digits}
          AND NOT (mt_m.status = 'FAILED' AND mt_m.attempts < ${RULES.messageRetryLimit}))`
      )
    )
    .orderBy(digits, asc(c.createdAt), asc(c.id))
    .limit(limit);
}

const m = marketingCampaigns;

/** Campaigns whose texts are due and not finished, the oldest first. */
export async function campaignsToText(
  q: Queryable,
  now: Date
): Promise<{ id: string; audience: string; textDueAt: Date; resendBroadcastId: string }[]> {
  return q
    .select({
      id: m.id,
      audience: m.audience,
      textDueAt: sql<Date>`${m.textDueAt}`.mapWith(m.textDueAt),
      resendBroadcastId: sql<string>`${m.resendBroadcastId}`,
    })
    .from(m)
    .where(and(lte(m.textDueAt, now), isNull(m.textFinishedAt), isNotNull(m.resendBroadcastId)))
    .orderBy(asc(m.textDueAt), asc(m.id));
}

/** Whether a campaign's texts may still go: asked before each one, so Cancel sending holds at once. */
export async function isTextOpen(q: Queryable, campaignId: string): Promise<boolean> {
  const [row] = await q
    .select({ id: m.id })
    .from(m)
    .where(and(eq(m.id, campaignId), isNotNull(m.textDueAt), isNull(m.textFinishedAt)));
  return row !== undefined;
}

/** Whether any of a campaign's texts went, or may have. */
export async function hasTexts(q: Queryable, campaignId: string): Promise<boolean> {
  const [row] = await q
    .select({ id: messages.id })
    .from(messages)
    .where(eq(messages.campaignId, campaignId))
    .limit(1);
  return row !== undefined;
}

/** What became of a campaign's texts, counted from the texts themselves. */
export async function campaignTextResults(
  q: Queryable,
  campaignId: string
): Promise<CampaignTextResults> {
  const [row] = await q
    .select({
      sent: count(sql`CASE WHEN ${messages.status} = 'SENT' THEN 1 END`),
      delivered: count(messages.deliveredAt),
      failed: count(sql`CASE WHEN ${messages.status} = 'FAILED' THEN 1 END`),
      // A STOP after it, with no later campaign's text in between to blame.
      unsubscribed: count(sql`CASE WHEN EXISTS (SELECT 1 FROM ${customers} mt_c
        WHERE mt_c.id = ${messages.customerId} AND mt_c.sms_opted_out_at >= ${messages.createdAt}
          AND NOT EXISTS (SELECT 1 FROM ${messages} mt_l WHERE mt_l.customer_id = mt_c.id
            AND mt_l.campaign_id IS NOT NULL AND mt_l.created_at > "message"."created_at"
            AND mt_l.created_at <= mt_c.sms_opted_out_at)) THEN 1 END`),
    })
    .from(messages)
    .where(eq(messages.campaignId, campaignId));
  const [cancelled] = await q
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.type, EVENT_TYPES.CAMPAIGN_TEXT_CANCELLED),
        sql`${events.data} ->> 'campaignId' = ${campaignId}`
      )
    )
    .limit(1);
  return {
    sent: Number(row?.sent ?? 0),
    delivered: Number(row?.delivered ?? 0),
    failed: Number(row?.failed ?? 0),
    unsubscribed: Number(row?.unsubscribed ?? 0),
    cancelled: cancelled !== undefined,
  };
}
