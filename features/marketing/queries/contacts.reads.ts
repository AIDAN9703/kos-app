import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  like,
  not,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { customers } from "@/database/schema";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { WhyNotTexted } from "../domain/textable";
import { AUDIENCE_ALL } from "../domain/lists";
import {
  PROFILE_CONSENT_SOURCE,
  TEST_ADDRESS_DOMAIN,
  type ResendAction,
  type WhyNotMailed,
} from "../domain/mailable";
import {
  hasUnsubscribedSql,
  mailableSql,
  onListSql,
  optedOutSql,
  resendActionSql,
  whyNotMailedSql,
  worksWithKosSql,
} from "./mailable-sql";
import { textableSql, whyNotTextedSql } from "./textable-sql";

/**
 * The marketing list, read from `customer` (rule 14.2). Everyone who gave KOS
 * Yachts their email is on it, unless the rule leaves them out
 * (domain/mailable.ts, asked here through mailable-sql.ts): "subscribed" is
 * someone who gets marketing email, "unsubscribed" someone who asked to stop.
 * The page shows the whole list everywhere. What goes to Resend, and how many
 * a campaign reaches, count only test addresses off the live site
 * (`testAddressesOnly`).
 */

const c = customers;

/** Gets marketing email, on the live site. */
const SUBSCRIBED = mailableSql();

/** Asked to stop. */
const UNSUBSCRIBED = optedOutSql();

/** One or the other: the list as its page shows it. */
const ON_LIST = onListSql();

/** Gets offers by text (rule 14.9), whatever they said to email. */
const SMS_SUBSCRIBED: SQL = sql`(${c.email} IS NOT NULL AND ${textableSql()})`;

/** No push has lifted Resend's copy of an unsubscribe since this yes. */
const notLiftedSince = (yes: SQL) => sql`NOT EXISTS (SELECT 1 FROM event mk_l
  WHERE mk_l.customer_id = ${c.id} AND mk_l.type = ${EVENT_TYPES.MARKETING_RESUBSCRIBED}
    AND mk_l.created_at >= ${yes})`;

/**
 * Said yes again after an unsubscribe KOS recorded, and Resend hasn't heard
 * of it yet: the sign that its copy of that old unsubscribe may be lifted
 * (pushContact's `reconsented`). Only the person's own yes counts, the News
 * switch in their profile (isOwnYes): after any other (the news form, a
 * booking, the old site's) Resend's unsubscribe stands. Either is enough:
 * - that yes on the row, newer than an unsubscribe it still keeps;
 * - a consent event where it replaced an unsubscribe. A new yes clears
 *   marketing_unsubscribed_at and keeps the old value in the event's
 *   `before`, a migrated unsubscribe too.
 *
 * Each yes lifts it once: the push that did it is in the history
 * (MARKETING_RESUBSCRIBED), and an unsubscribe Resend shows after that is a
 * newer one, which wins.
 */
const RECONSENTED: SQL = sql`(NOT ${hasUnsubscribedSql()} AND (
  (${c.marketingUnsubscribedAt} IS NOT NULL
    AND ${c.marketingConsentSource} IS NOT DISTINCT FROM ${PROFILE_CONSENT_SOURCE}
    AND ${notLiftedSince(sql`${c.marketingConsentAt}`)})
  OR EXISTS (SELECT 1 FROM event mk_y
    WHERE mk_y.customer_id = ${c.id}
      AND mk_y.type = ${EVENT_TYPES.CONSENT_CHANGED}
      AND mk_y.data ->> 'kind' = 'MARKETING_EMAIL'
      AND mk_y.data ->> 'given' = 'true'
      AND mk_y.data ->> 'source' = ${PROFILE_CONSENT_SOURCE}
      AND mk_y."before" ->> 'marketingUnsubscribedAt' IS NOT NULL
      AND ${notLiftedSince(sql`mk_y.created_at`)})
))`;

/**
 * A change that still has to reach Resend (resendAction); with
 * `removalsOnly`, only the ones that take someone off its lists.
 */
function pending(testAddressesOnly: boolean, removalsOnly = false): SQL {
  const action = resendActionSql({ testAddressesOnly });
  return removalsOnly ? sql`${action} IN ('UNSUBSCRIBE', 'TAKE_OUT')` : sql`${action} IS NOT NULL`;
}

/** `%text%` for ILIKE, with the user's own % and _ taken literally. */
function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

/** "sms": who gets offers by text, on the email list or not (someone who works with KOS). */
type ContactFilter = "subscribed" | "unsubscribed" | "sms" | "pending";

/** What the Mailing list shows: a search (name or email), a list, and which contacts. */
export interface ContactsFilter {
  text?: string;
  /** One list: customer.source. */
  source?: string;
  filter?: ContactFilter;
  testAddressesOnly: boolean;
}

/** The Mailing list's filter in SQL: the page and its download share it. */
function contactsWhere(f: ContactsFilter): SQL {
  const text = f.text?.trim();
  return and(
    f.filter === "sms" ? SMS_SUBSCRIBED : ON_LIST,
    text ? or(ilike(c.email, likeContains(text)), ilike(c.name, likeContains(text))) : undefined,
    f.source ? eq(c.source, f.source) : undefined,
    f.filter === "subscribed" ? SUBSCRIBED : undefined,
    f.filter === "unsubscribed" ? UNSUBSCRIBED : undefined,
    f.filter === "pending" ? pending(f.testAddressesOnly) : undefined
  )!;
}

/** The newest yes (or customer) first, then by address: the list's order, and its download's. */
const LIST_ORDER = [desc(sql`coalesce(${c.marketingConsentAt}, ${c.createdAt})`), asc(c.email)];

/**
 * Gets marketing email, or asked to stop. LEFT_OUT: neither, someone the email rule leaves out who
 * is only shown among the SMS subscribers.
 */
export type ListStatus = "SUBSCRIBED" | "UNSUBSCRIBED" | "LEFT_OUT";

const CONTACT_COLUMNS = {
  id: c.id,
  email: sql<string>`${c.email}`,
  name: c.name,
  source: c.source,
  status: sql<ListStatus>`CASE WHEN ${hasUnsubscribedSql()} THEN 'UNSUBSCRIBED' WHEN ${SUBSCRIBED} THEN 'SUBSCRIBED' ELSE 'LEFT_OUT' END`,
  smsSubscribed: sql<boolean>`${textableSql()}`,
  marketingConsentAt: c.marketingConsentAt,
  marketingConsentSource: c.marketingConsentSource,
  marketingUnsubscribedAt: c.marketingUnsubscribedAt,
  resendSyncedAt: c.resendSyncedAt,
  createdAt: c.createdAt,
};

export interface ContactRow {
  id: string;
  email: string;
  name: string;
  source: string;
  status: ListStatus;
  /** Gets offers by text. */
  smsSubscribed: boolean;
  /** A yes on record, if there is one: nobody needs it to be on the list. */
  marketingConsentAt: Date | null;
  marketingConsentSource: string | null;
  marketingUnsubscribedAt: Date | null;
  resendSyncedAt: Date | null;
  createdAt: Date;
}

/** One page of the mailing list. `page` starts at 1. */
export async function listContacts(
  q: Queryable,
  f: ContactsFilter & { page: number; pageSize: number }
): Promise<{ rows: ContactRow[]; total: number }> {
  const where = contactsWhere(f);
  const pageSize = Math.max(1, Math.min(f.pageSize, 200));
  const rows = await q
    .select(CONTACT_COLUMNS)
    .from(c)
    .where(where)
    .orderBy(...LIST_ORDER)
    .limit(pageSize)
    .offset((Math.max(1, f.page) - 1) * pageSize);
  const [{ total }] = await q.select({ total: count() }).from(c).where(where);
  return { rows, total };
}

/**
 * Everyone the Mailing list's filter shows, in its order, for the download:
 * at most `max` + 1, so the caller can tell there are more than it takes.
 */
export async function contactsForExport(
  q: Queryable,
  f: ContactsFilter & { max: number }
): Promise<ContactRow[]> {
  return q
    .select(CONTACT_COLUMNS)
    .from(c)
    .where(contactsWhere(f))
    .orderBy(...LIST_ORDER)
    .limit(Math.max(1, f.max) + 1);
}

interface ListCount {
  source: string;
  subscribed: number;
}

/**
 * The numbers on the marketing pages. `lists` are the ones a campaign can go
 * to (someone on them is subscribed), largest first; `allLists` adds the ones
 * where everyone has unsubscribed, for the list filter.
 */
export async function contactSummary(
  q: Queryable,
  testAddressesOnly: boolean
): Promise<{
  /** Everyone on the list: subscribed or unsubscribed. */
  total: number;
  subscribed: number;
  unsubscribed: number;
  /** Who gets offers by text, in all and by list (customer.source). */
  sms: { all: number; bySource: Record<string, number> };
  pending: number;
  lists: ListCount[];
  allLists: (ListCount & { unsubscribed: number })[];
}> {
  const subscribed = sql<number>`(count(*) FILTER (WHERE ${SUBSCRIBED}))::int`;
  const [rows, texted, waiting] = await Promise.all([
    q
      .select({ source: c.source, total: count(), subscribed })
      .from(c)
      .where(ON_LIST)
      .groupBy(c.source)
      .orderBy(desc(subscribed), asc(c.source)),
    q.select({ source: c.source, n: count() }).from(c).where(SMS_SUBSCRIBED).groupBy(c.source),
    pendingCount(q, testAddressesOnly),
  ]);
  const smsBySource = Object.fromEntries(texted.map((r) => [r.source, Number(r.n)]));
  const allLists = rows.map((r) => ({
    source: r.source,
    subscribed: Number(r.subscribed),
    unsubscribed: Number(r.total) - Number(r.subscribed),
  }));
  const sum = (key: "subscribed" | "unsubscribed") => allLists.reduce((n, l) => n + l[key], 0);
  return {
    total: sum("subscribed") + sum("unsubscribed"),
    subscribed: sum("subscribed"),
    unsubscribed: sum("unsubscribed"),
    sms: { all: Object.values(smsBySource).reduce((n, k) => n + k, 0), bySource: smsBySource },
    pending: waiting,
    lists: allLists
      .filter((l) => l.subscribed > 0)
      .map((l) => ({ source: l.source, subscribed: l.subscribed })),
    allLists,
  };
}

/**
 * How many changes still have to reach Resend; with `removalsOnly`, only the
 * ones that take someone off its lists, which a campaign must wait for: an
 * unsubscribe, or someone the rule leaves out now.
 */
export async function pendingCount(
  q: Queryable,
  testAddressesOnly: boolean,
  o: { removalsOnly?: boolean } = {}
): Promise<number> {
  const [row] = await q
    .select({ n: count() })
    .from(c)
    .where(pending(testAddressesOnly, o.removalsOnly));
  return Number(row?.n ?? 0);
}

/**
 * How many people a campaign reaches: the ones who get marketing email, all of them (or all of one
 * `audience`) and by list (customer.source), the largest first. `ready` are the ones Resend already
 * has: the rest are still on their way there, and a campaign that goes now misses them.
 * `testAddressesOnly` (off the live site): only the …@resend.dev ones, the only ones the sync puts
 * in the "[test]" segments, so the count is who really gets it.
 */
export async function audienceSizes(
  q: Queryable,
  testAddressesOnly: boolean,
  audience: string = AUDIENCE_ALL
): Promise<{ all: number; ready: number; lists: (ListCount & { ready: number })[] }> {
  const rows = await q
    .select({ source: c.source, subscribed: count(), ready: count(c.resendContactId) })
    .from(c)
    .where(
      and(
        mailableSql({ testAddressesOnly }),
        audience === AUDIENCE_ALL ? undefined : eq(c.source, audience)
      )
    )
    .groupBy(c.source)
    .orderBy(desc(count()), asc(c.source));
  const lists = rows.map((r) => ({
    source: r.source,
    subscribed: Number(r.subscribed),
    ready: Number(r.ready),
  }));
  const sum = (key: "subscribed" | "ready") => lists.reduce((n, l) => n + l[key], 0);
  return { all: sum("subscribed"), ready: sum("ready"), lists };
}

interface SyncedSubscriber {
  id: string;
  email: string;
  resendContactId: string | null;
  updatedAt: Date;
}

/**
 * Of these (lower-case) addresses, which Resend shows unsubscribed, the
 * customers KOS doesn't have as unsubscribed: the ones whose unsubscribe KOS
 * missed. Someone the rule leaves out counts too: their unsubscribe must hold
 * the day it lets them back in. One with a change still waiting is left to
 * the sync, which reads Resend before it pushes (and knows who agreed again
 * since).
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
        testAddressesOnly ? like(c.email, `%${TEST_ADDRESS_DOMAIN}`) : undefined,
        not(hasUnsubscribedSql()),
        or(isNotNull(c.resendSyncedAt), not(SUBSCRIBED))
      )
    );
}

export interface PendingContact {
  id: string;
  /** Null once it was cleared: Resend may still have them under the old one. */
  email: string | null;
  name: string;
  source: string;
  /** What Resend is told (resendAction). */
  action: ResendAction;
  resendContactId: string | null;
  /** Subscribed again after an unsubscribe KOS recorded (RECONSENTED). */
  reconsented: boolean;
  updatedAt: Date;
}

/**
 * The changes waiting for Resend: the ones that take someone off its lists
 * first (a campaign waits for them), then the oldest change first. `skipIds`
 * leaves out contacts Resend already refused in this round, so they don't
 * hold the head of the queue.
 */
export async function pendingForResend(
  q: Queryable,
  f: { limit: number; testAddressesOnly: boolean; skipIds?: readonly string[] }
): Promise<PendingContact[]> {
  // pending() lets in no null.
  const action = resendActionSql({
    testAddressesOnly: f.testAddressesOnly,
  }) as SQL<ResendAction>;
  return (
    q
      .select({
        id: c.id,
        email: c.email,
        name: c.name,
        source: c.source,
        action,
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
      // false sorts first: the ones coming off.
      .orderBy(sql`(${action} = 'SUBSCRIBE')`, asc(c.updatedAt), asc(c.id))
      .limit(Math.max(1, Math.min(f.limit, 5000)))
  );
}

/** Of these (normalized) addresses, the ones KOS already has as a customer, with what each has said. */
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

/**
 * Of these (normalized) addresses, the ones KOS has no customer for whom the
 * rule would leave out all the same: a captain's or a staff login, a broker's
 * or an owner's address, a deactivated login. A file of people skips them, as
 * adding one by hand does.
 */
export async function leftOutByEmail(
  q: Queryable,
  emails: readonly string[]
): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < emails.length; i += 1000) {
    const chunk = emails.slice(i, i + 1000);
    // Each address as the customer it would become: nothing said, no login of its own.
    const values = sql.join(
      chunk.map((email) => sql`(${email}::text)`),
      sql`, `
    );
    const { rows } = await q.execute<{ email: string }>(sql`
      SELECT "x"."email" FROM (
        SELECT v.column1 AS email, NULL::uuid AS user_id, NULL::uuid AS broker_id,
          NULL::timestamptz AS marketing_consent_at, NULL::text AS marketing_consent_source,
          NULL::timestamptz AS marketing_unsubscribed_at
        FROM (VALUES ${values}) AS v
      ) AS "x"
      WHERE NOT ${mailableSql({ alias: "x" })}
        AND NOT EXISTS (SELECT 1 FROM customer mk_c WHERE mk_c.email = "x"."email")`);
    for (const row of rows) found.add(row.email);
  }
  return found;
}

interface MarketingStanding {
  /** Why they get no marketing email on the live site, or null when they do. */
  whyNot: WhyNotMailed | null;
  /** The same, for offers by text. */
  whyNotTexted: WhyNotTexted | null;
  /** Staff, captain, crew, an owner or a broker: they get it only once they switch News on. */
  worksWithKos: boolean;
}

/** Where one customer stands under the rule: their page, and the News switch in their profile. Null when there's no such customer. */
export async function marketingStanding(
  q: Queryable,
  customerId: string
): Promise<MarketingStanding | null> {
  const [row] = await q
    .select({
      whyNot: whyNotMailedSql(),
      whyNotTexted: whyNotTextedSql(),
      worksWithKos: worksWithKosSql(),
    })
    .from(c)
    .where(eq(c.id, customerId));
  return row ?? null;
}
