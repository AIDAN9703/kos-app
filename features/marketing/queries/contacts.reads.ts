import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  not,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { customers, events } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AUDIENCE_ALL } from "../domain/lists";
import { TEST_ADDRESS_DOMAIN } from "../marketing.config";

/**
 * The marketing list, read from `customer` (rule 14.2). A customer is on it
 * once they have a marketing record: consent given, an unsubscribe, or a
 * contact in Resend. Nobody is on it just for booking or asking.
 */

const c = customers;

/** Consent newer than any unsubscribe: hasMarketingConsent in features/customers, in SQL. */
const SUBSCRIBED: SQL = sql`(${c.marketingConsentAt} IS NOT NULL AND (${c.marketingUnsubscribedAt} IS NULL OR ${c.marketingUnsubscribedAt} < ${c.marketingConsentAt}))`;

/**
 * Subscribed again after an unsubscribe KOS recorded: the sign that Resend's
 * copy of that old unsubscribe may be lifted (pushContact's `reconsented`).
 * Either is enough:
 * - consent newer than an unsubscribe the row still keeps;
 * - a consent event that replaced an unsubscribe. Giving consent again
 *   (recordConsent, the booking form) clears marketing_unsubscribed_at and
 *   keeps the old value in the event's `before`, a migrated unsubscribe too.
 */
const RECONSENTED: SQL = sql`(${SUBSCRIBED} AND (${c.marketingUnsubscribedAt} IS NOT NULL OR EXISTS (
  SELECT 1 FROM ${events}
  WHERE ${events.customerId} = ${c.id}
    AND ${events.type} = ${EVENT_TYPES.CONSENT_CHANGED}
    AND ${events.data} ->> 'kind' = 'MARKETING_EMAIL'
    AND ${events.data} ->> 'given' = 'true'
    AND ${events.before} ->> 'marketingUnsubscribedAt' IS NOT NULL
)))`;

const ON_LIST: SQL = and(
  isNotNull(c.email),
  or(
    isNotNull(c.marketingConsentAt),
    isNotNull(c.marketingUnsubscribedAt),
    isNotNull(c.resendContactId)
  )
)!;

/** Outside production only test addresses are pushed, so only they count as waiting. */
function pushable(testAddressesOnly: boolean): SQL | undefined {
  return testAddressesOnly ? like(c.email, `%${TEST_ADDRESS_DOMAIN}`) : undefined;
}

/** A change that still has to reach Resend. */
function pending(testAddressesOnly: boolean): SQL {
  return and(isNull(c.resendSyncedAt), ON_LIST, pushable(testAddressesOnly))!;
}

/** `%text%` for ILIKE, with the user's own % and _ taken literally. */
function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

type ContactFilter = "subscribed" | "unsubscribed" | "pending";

export interface ContactRow {
  id: string;
  email: string;
  name: string;
  source: string;
  marketingConsentAt: Date | null;
  marketingConsentSource: string | null;
  marketingUnsubscribedAt: Date | null;
  resendSyncedAt: Date | null;
  createdAt: Date;
}

/** The contacts list: newest consent (or customer) first. `page` starts at 1. */
export async function listContacts(
  q: Queryable,
  f: {
    text?: string;
    source?: string;
    filter?: ContactFilter;
    page: number;
    pageSize: number;
    testAddressesOnly: boolean;
  }
): Promise<{ rows: ContactRow[]; total: number }> {
  const text = f.text?.trim();
  const where = and(
    ON_LIST,
    text ? or(ilike(c.email, likeContains(text)), ilike(c.name, likeContains(text))) : undefined,
    f.source ? eq(c.source, f.source) : undefined,
    f.filter === "subscribed" ? SUBSCRIBED : undefined,
    f.filter === "unsubscribed" ? not(SUBSCRIBED) : undefined,
    f.filter === "pending" ? pending(f.testAddressesOnly) : undefined
  );
  const pageSize = Math.max(1, Math.min(f.pageSize, 200));
  const rows = await q
    .select({
      id: c.id,
      email: sql<string>`${c.email}`,
      name: c.name,
      source: c.source,
      marketingConsentAt: c.marketingConsentAt,
      marketingConsentSource: c.marketingConsentSource,
      marketingUnsubscribedAt: c.marketingUnsubscribedAt,
      resendSyncedAt: c.resendSyncedAt,
      createdAt: c.createdAt,
    })
    .from(c)
    .where(where)
    .orderBy(desc(sql`coalesce(${c.marketingConsentAt}, ${c.createdAt})`), asc(c.email))
    .limit(pageSize)
    .offset((Math.max(1, f.page) - 1) * pageSize);
  const [{ total }] = await q.select({ total: count() }).from(c).where(where);
  return { rows, total };
}

/** The numbers on the marketing pages, and each list's subscribed count. */
export async function contactSummary(
  q: Queryable,
  testAddressesOnly: boolean
): Promise<{
  total: number;
  subscribed: number;
  pending: number;
  lists: { source: string; subscribed: number }[];
}> {
  const [[totals], lists] = await Promise.all([
    q
      .select({
        total: count(),
        subscribed: sql<number>`count(*) FILTER (WHERE ${SUBSCRIBED})::int`,
        pending: sql<number>`count(*) FILTER (WHERE ${pending(testAddressesOnly)})::int`,
      })
      .from(c)
      .where(ON_LIST),
    q
      .select({ source: c.source, subscribed: count() })
      .from(c)
      .where(and(isNotNull(c.email), SUBSCRIBED))
      .groupBy(c.source)
      .orderBy(desc(count()), asc(c.source)),
  ]);
  return {
    total: Number(totals?.total ?? 0),
    subscribed: Number(totals?.subscribed ?? 0),
    pending: Number(totals?.pending ?? 0),
    lists: lists.map((l) => ({ source: l.source, subscribed: Number(l.subscribed) })),
  };
}

/**
 * How many changes still have to reach Resend; with `unsubscribesOnly`, only
 * the ones that take someone off (the ones a campaign must wait for).
 */
export async function pendingCount(
  q: Queryable,
  testAddressesOnly: boolean,
  o: { unsubscribesOnly?: boolean } = {}
): Promise<number> {
  const [row] = await q
    .select({ n: count() })
    .from(c)
    .where(and(pending(testAddressesOnly), o.unsubscribesOnly ? not(SUBSCRIBED) : undefined));
  return Number(row?.n ?? 0);
}

/**
 * Subscribed customers a campaign to this audience (ALL or a source) reaches.
 * `testAddressesOnly` (outside production): only the …@resend.dev ones, the
 * only ones the sync puts in the "[test]" segments, so the count is who
 * really gets it.
 */
export async function audienceSize(
  q: Queryable,
  audience: string,
  testAddressesOnly: boolean
): Promise<number> {
  const [row] = await q
    .select({ n: count() })
    .from(c)
    .where(
      and(
        isNotNull(c.email),
        SUBSCRIBED,
        pushable(testAddressesOnly),
        audience === AUDIENCE_ALL ? undefined : eq(c.source, audience)
      )
    );
  return Number(row?.n ?? 0);
}

/**
 * Every audience's size at once (the editor's list picker): everyone, and
 * each list (customer.source) with subscribed customers. Counted as
 * audienceSize counts.
 */
export async function audienceSizes(
  q: Queryable,
  testAddressesOnly: boolean
): Promise<{ all: number; lists: { source: string; subscribed: number }[] }> {
  const rows = await q
    .select({ source: c.source, subscribed: count() })
    .from(c)
    .where(and(isNotNull(c.email), SUBSCRIBED, pushable(testAddressesOnly)))
    .groupBy(c.source)
    .orderBy(desc(count()), asc(c.source));
  const lists = rows.map((r) => ({ source: r.source, subscribed: Number(r.subscribed) }));
  return { all: lists.reduce((sum, l) => sum + l.subscribed, 0), lists };
}

export interface SyncedSubscriber {
  id: string;
  email: string;
  resendContactId: string | null;
  updatedAt: Date;
}

/**
 * Of these (lower-case) addresses, the customers who are subscribed and have
 * nothing waiting for Resend: the ones whose Resend unsubscribe KOS missed.
 * One with a change still waiting is left to the sync, which reads Resend
 * before it pushes (and knows who agreed again since).
 */
export async function syncedSubscribersByEmail(
  q: Queryable,
  emails: readonly string[],
  testAddressesOnly: boolean
): Promise<SyncedSubscriber[]> {
  if (emails.length === 0) return [];
  return q
    .select({
      id: c.id,
      email: sql<string>`${c.email}`,
      resendContactId: c.resendContactId,
      updatedAt: c.updatedAt,
    })
    .from(c)
    .where(
      and(
        inArray(c.email, [...emails]),
        SUBSCRIBED,
        isNotNull(c.resendSyncedAt),
        pushable(testAddressesOnly)
      )
    );
}

export interface PendingContact {
  id: string;
  email: string;
  name: string;
  source: string;
  marketingConsentAt: Date | null;
  marketingUnsubscribedAt: Date | null;
  resendContactId: string | null;
  /** Subscribed again after an unsubscribe KOS recorded (RECONSENTED). */
  reconsented: boolean;
  updatedAt: Date;
}

/**
 * The changes waiting for Resend: unsubscribes first (a campaign waits for
 * them), then the oldest change first. `skipIds` leaves out contacts Resend
 * already refused in this round, so they don't hold the head of the queue.
 */
export async function pendingForResend(
  q: Queryable,
  f: { limit: number; testAddressesOnly: boolean; skipIds?: readonly string[] }
): Promise<PendingContact[]> {
  return (
    q
      .select({
        id: c.id,
        email: sql<string>`${c.email}`,
        name: c.name,
        source: c.source,
        marketingConsentAt: c.marketingConsentAt,
        marketingUnsubscribedAt: c.marketingUnsubscribedAt,
        resendContactId: c.resendContactId,
        reconsented: sql<boolean>`${RECONSENTED}`,
        updatedAt: c.updatedAt,
      })
      .from(c)
      .where(
        and(
          pending(f.testAddressesOnly),
          f.skipIds?.length ? notInArray(c.id, [...f.skipIds]) : undefined
        )
      )
      // false sorts first: the unsubscribes.
      .orderBy(sql`${SUBSCRIBED}`, asc(c.updatedAt), asc(c.id))
      .limit(Math.max(1, Math.min(f.limit, 5000)))
  );
}

/** The marketing record of each of these (normalized) addresses that is a customer. */
export async function marketingStateByEmail(
  q: Queryable,
  emails: readonly string[]
): Promise<
  { email: string; marketingConsentAt: Date | null; marketingUnsubscribedAt: Date | null }[]
> {
  const found: {
    email: string;
    marketingConsentAt: Date | null;
    marketingUnsubscribedAt: Date | null;
  }[] = [];
  for (let i = 0; i < emails.length; i += 1000) {
    const chunk = emails.slice(i, i + 1000);
    if (chunk.length === 0) continue;
    const rows = await q
      .select({
        email: sql<string>`${c.email}`,
        marketingConsentAt: c.marketingConsentAt,
        marketingUnsubscribedAt: c.marketingUnsubscribedAt,
      })
      .from(c)
      .where(inArray(c.email, chunk));
    found.push(...rows);
  }
  return found;
}
