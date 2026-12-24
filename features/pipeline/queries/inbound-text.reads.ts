import { and, desc, eq, gte, inArray, or, sql } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { events, inquiries, messages, ownerAccounts, trips } from "@/database/schema";
import { phoneDigitsMatch } from "@/features/customers/queries/customers.reads";
import { lastEndSql, staffDraftSql } from "@/features/trips/queries/trip-sql";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { OPEN_STAGES } from "@/shared/domain/values";

/** What recordInboundText looks up: who a phone belongs to, and what they're likely writing about. */

/** What the last text to a phone was about. Null when none went out since `since`. */
export async function lastTextTo(q: Queryable, digits: string, since: Date) {
  const [row] = await q
    .select({
      customerId: messages.customerId,
      tripId: messages.tripId,
      ownerAccountId: messages.ownerAccountId,
      campaignId: messages.campaignId,
    })
    .from(messages)
    .where(
      and(
        eq(messages.channel, "SMS"),
        eq(messages.status, "SENT"),
        gte(messages.createdAt, since),
        phoneDigitsMatch(digits, messages.toAddress)
      )
    )
    .orderBy(desc(messages.createdAt))
    .limit(1);
  return row ?? null;
}

/** The owner whose contact phone this is (the first by name when several share it). */
export async function ownerByPhone(q: Queryable, digits: string) {
  const [row] = await q
    .select({ id: ownerAccounts.id, name: ownerAccounts.name })
    .from(ownerAccounts)
    .where(phoneDigitsMatch(digits, ownerAccounts.contactPhone))
    .orderBy(ownerAccounts.name)
    .limit(1);
  return row ?? null;
}

/**
 * The trip these guests' text is about: the one the last text to them named, else the one
 * that ends soonest. Open trips, and those that ended since `endedSince` (something left on
 * board). Never one still in checkout, nor a draft the guest hasn't been sent.
 */
export async function tripForText(
  q: Queryable,
  customerIds: string[],
  o: { textedAbout: string | null; endedSince: Date }
) {
  if (customerIds.length === 0) return null;
  const ended = sql`${lastEndSql}`;
  const since = sql`${o.endedSince.toISOString()}::timestamptz`;
  const [row] = await q
    .select({ id: trips.id, number: trips.number, customerId: trips.customerId })
    .from(trips)
    .where(
      and(
        inArray(trips.customerId, customerIds),
        eq(trips.hiddenUntilPaid, false),
        sql`NOT ${staffDraftSql}`,
        inArray(trips.stage, [...OPEN_STAGES, "COMPLETED"]),
        or(sql`${ended} IS NULL`, sql`${ended} >= ${since}`)
      )
    )
    .orderBy(
      sql`${trips.id} = ${o.textedAbout ?? null}::uuid DESC NULLS LAST`,
      sql`${trips.stage} = 'COMPLETED'`,
      sql`${ended} ASC NULLS LAST`
    )
    .limit(1);
  return row ?? null;
}

/** Their newest lead still being worked. */
export async function leadForText(q: Queryable, customerIds: string[]) {
  if (customerIds.length === 0) return null;
  const [row] = await q
    .select({ id: inquiries.id, customerId: inquiries.customerId })
    .from(inquiries)
    .where(
      and(inArray(inquiries.customerId, customerIds), inArray(inquiries.status, ["NEW", "REPLIED"]))
    )
    .orderBy(desc(inquiries.createdAt))
    .limit(1);
  return row ?? null;
}

/** Whether this text is already on a lead or an owner (Twilio tried the webhook twice). */
export async function textRecorded(q: Queryable, sid: string, since: Date): Promise<boolean> {
  const [row] = await q
    .select({ id: events.id })
    .from(events)
    .where(
      and(
        eq(events.type, EVENT_TYPES.CONTACT_RECEIVED),
        gte(events.createdAt, since),
        sql`${events.data}->>'messageSid' = ${sid}`
      )
    )
    .limit(1);
  return Boolean(row);
}
