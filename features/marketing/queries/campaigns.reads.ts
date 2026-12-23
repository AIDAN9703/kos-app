import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { events, marketingCampaigns, offers, users } from "@/database/schema";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { toCampaignOffer } from "../domain/campaign-offer";
import type { CampaignSender } from "../domain/campaign-words";
import type {
  Campaign,
  CampaignListItem,
  CampaignOffer,
  CampaignResults,
} from "../marketing.types";

/** Marketing campaigns: written in admin, sent as Resend broadcasts. */

const c = marketingCampaigns;

const listColumns = {
  id: c.id,
  name: c.name,
  subject: c.subject,
  audience: c.audience,
  status: c.status,
  imageUrl: c.imageUrl,
  offerCode: offers.code,
  plannedFor: c.plannedFor,
  scheduledAt: c.scheduledAt,
  sentAt: c.sentAt,
  recipientCount: c.recipientCount,
  resendBroadcastId: c.resendBroadcastId,
  updatedAt: c.updatedAt,
  counts: {
    delivered: c.deliveredCount,
    opened: c.openedCount,
    clicked: c.clickedCount,
    bounced: c.bouncedCount,
    complained: c.complainedCount,
    unsubscribed: c.unsubscribedCount,
    at: c.resultsAt,
  },
};

/** The counts are written together (saveResults), so with a time none is missing. */
type Counts = { [K in keyof CampaignResults]: CampaignResults[K] | null };
const resultsOf = (r: Counts): CampaignResults | null =>
  r.at === null
    ? null
    : {
        delivered: r.delivered ?? 0,
        opened: r.opened ?? 0,
        clicked: r.clicked ?? 0,
        bounced: r.bounced ?? 0,
        complained: r.complained ?? 0,
        unsubscribed: r.unsubscribed ?? 0,
        at: r.at,
      };

/** Every campaign, most recently changed first. */
export async function listCampaigns(q: Queryable): Promise<CampaignListItem[]> {
  const rows = await q
    .select(listColumns)
    .from(c)
    .leftJoin(offers, eq(offers.id, c.offerId))
    .orderBy(desc(c.updatedAt));
  return rows.map(({ counts, ...row }) => ({ ...row, results: resultsOf(counts) }));
}

export async function getCampaign(
  q: Queryable,
  id: string,
  now: Date = new Date()
): Promise<Campaign | null> {
  const [row] = await q
    .select({
      ...listColumns,
      previewText: c.previewText,
      heading: c.heading,
      body: c.body,
      buttonLabel: c.buttonLabel,
      buttonUrl: c.buttonUrl,
      offerId: c.offerId,
    })
    .from(c)
    .leftJoin(offers, eq(offers.id, c.offerId))
    .where(eq(c.id, id))
    .limit(1);
  if (!row) return null;
  const { counts, ...campaign } = row;
  const offer = row.offerId === null ? null : await getOfferSummary(q, row.offerId, now);
  return { ...campaign, results: resultsOf(counts), offer: offer && toCampaignOffer(offer) };
}

/** How many campaigns went out with this offer's code. */
export async function countSentWithOffer(q: Queryable, offerId: string): Promise<number> {
  const [row] = await q
    .select({ n: count() })
    .from(c)
    .where(and(eq(c.offerId, offerId), eq(c.status, "SENT")));
  return row.n;
}

/** What Resend is asked about one campaign that went out. */
export interface SentBroadcast {
  id: string;
  resendBroadcastId: string;
  /** From when to count: never after its first email went. */
  since: Date;
}

/** The campaigns that went out since then and have a broadcast, the newest first. */
export async function broadcastsSentSince(q: Queryable, since: Date): Promise<SentBroadcast[]> {
  return q
    .select({
      id: c.id,
      resendBroadcastId: sql<string>`${c.resendBroadcastId}`,
      // A schedule starts at its time; Resend's own sent time can be when it finished.
      since: sql<Date>`coalesce(${c.scheduledAt}, ${c.sentAt})`.mapWith(c.sentAt),
    })
    .from(c)
    .where(and(eq(c.status, "SENT"), isNotNull(c.resendBroadcastId), gte(c.sentAt, since)))
    .orderBy(desc(c.sentAt));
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
      id: c.id,
      resendBroadcastId: sql<string>`${c.resendBroadcastId}`,
      scheduledAt: c.scheduledAt,
    })
    .from(c)
    .where(and(eq(c.status, "SCHEDULED"), isNotNull(c.resendBroadcastId), lte(c.scheduledAt, now)))
    .orderBy(asc(c.scheduledAt), asc(c.id))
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

/**
 * The offer as an email that went out at `at` showed it: its last day may have moved since, and the
 * history keeps the day each change replaced (changeOffer). What it gives can't have.
 */
export async function offerAsEmailed(
  q: Queryable,
  offer: CampaignOffer,
  at: Date
): Promise<CampaignOffer> {
  const [moved] = await q
    .select({ endsAt: sql<string | null>`${events.before} ->> 'endsAt'` })
    .from(events)
    .where(
      and(
        eq(events.type, EVENT_TYPES.OFFER_CHANGED),
        sql`${events.data} ->> 'offerId' = ${offer.id}`,
        sql`jsonb_exists(${events.before}, 'endsAt')`,
        gt(events.createdAt, at)
      )
    )
    .orderBy(asc(events.createdAt), asc(events.id))
    .limit(1);
  if (!moved) return offer;
  return { ...offer, endsAt: moved.endsAt === null ? null : new Date(moved.endsAt) };
}
