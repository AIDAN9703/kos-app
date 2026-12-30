import { and, desc, eq, ilike, inArray, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, customers, users } from "@/database/schema";
import { isBrokerSql } from "@/features/commissions/queries/brokers.reads";
import { hasUnsubscribedSql } from "@/features/marketing/queries/mailable-sql";
import { onOwnerTeamSql } from "@/features/users/queries/login-history.reads";
import { normalizeEmail, phoneDigits } from "@/shared/domain/contact";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { ClientBrokerOption, CustomerOption, CustomerRow } from "../customer.types";
import type { GuestHistory } from "../domain/guest-delete";
import { listOnlySql } from "./list-only.reads";

/**
 * Customer reads. A customer is found by email (lowercased, never a relay
 * address) or by phone digits (rule 2.1).
 */

export async function getCustomer(q: Queryable, id: string): Promise<CustomerRow | null> {
  // A malformed id (from a link) is "not found", not a Postgres error.
  if (!isUuid(id)) return null;
  const [row] = await q.select().from(customers).where(eq(customers.id, id)).limit(1);
  return row ?? null;
}

export async function findCustomerByEmail(
  q: Queryable,
  email: string
): Promise<CustomerRow | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  const [row] = await q.select().from(customers).where(eq(customers.email, normalized)).limit(1);
  return row ?? null;
}

/**
 * Matches a phone by its digits. A US number matches with or without its
 * leading 1, so "(305) 555-1234" finds "+13055551234" and the other way round.
 * Shared with setSmsOptOutByPhone. `column`: the customer's phone, or a
 * login's.
 */
export function phoneDigitsMatch(digits: string, column: AnyColumn = customers.phone): SQL {
  const stored = sql`regexp_replace(coalesce(${column}, ''), '\\D', '', 'g')`;
  const variants = [digits];
  if (digits.length === 10) variants.push(`1${digits}`);
  if (digits.length === 11 && digits.startsWith("1")) variants.push(digits.slice(1));
  return sql`${stored} IN (${sql.join(
    variants.map((v) => sql`${v}`),
    sql`, `
  )})`;
}

/** Every customer whose phone has these digits (oldest first). */
export async function findCustomersByPhone(q: Queryable, digits: string): Promise<CustomerRow[]> {
  const clean = phoneDigits(digits);
  if (!clean) return [];
  return q.select().from(customers).where(phoneDigitsMatch(clean)).orderBy(customers.createdAt);
}

export async function findCustomerByUser(
  q: Queryable,
  userId: string
): Promise<CustomerRow | null> {
  const [row] = await q.select().from(customers).where(eq(customers.userId, userId)).limit(1);
  return row ?? null;
}

/**
 * The logins with this email or phone, each with the customer linked to it
 * (null until their first verified sign-in makes one).
 */
export async function findLoginsByContact(
  q: Queryable,
  c: { email: string | null; digits: string | null }
): Promise<{ userId: string; customerId: string | null }[]> {
  const email = normalizeEmail(c.email);
  const digits = phoneDigits(c.digits);
  if (!email && !digits) return [];
  return q
    .select({ userId: users.id, customerId: customers.id })
    .from(users)
    .leftJoin(customers, eq(customers.userId, users.id))
    .where(
      or(
        email ? sql`lower(${users.email}) = ${email}` : undefined,
        digits ? phoneDigitsMatch(digits, users.phoneNumber) : undefined
      )
    );
}

/** The Better Auth user fields that decide linking: only a verified email links (section 9). */
export interface UserContact {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
  firstName: string | null;
  lastName: string | null;
  phoneNumber: string | null;
  phoneVerified: boolean;
}

export async function getUserContact(q: Queryable, userId: string): Promise<UserContact | null> {
  const [row] = await q
    .select({
      id: users.id,
      email: users.email,
      emailVerified: users.emailVerified,
      name: users.name,
      firstName: users.firstName,
      lastName: users.lastName,
      phoneNumber: users.phoneNumber,
      phoneVerified: users.phoneVerified,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row ?? null;
}

/** `%text%` for ILIKE, with the user's own % and _ taken literally. */
function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Email, phone digits or name contain the text. Null for blank text. */
function textFilter(text: string | undefined): SQL | undefined {
  const t = text?.trim();
  if (!t) return undefined;
  const pattern = likeContains(t);
  const digits = t.replace(/\D/g, "");
  return or(
    ilike(customers.name, pattern),
    ilike(customers.email, pattern),
    ilike(customers.relayEmail, pattern),
    ilike(customers.company, pattern),
    digits.length >= 3
      ? sql`regexp_replace(coalesce(${customers.phone}, ''), '\\D', '', 'g') LIKE ${`%${digits}%`}`
      : undefined
  );
}

// ---------------------------------------------------------------------------
// A broker's own clients: the customers linked to their broker record
// (customer.broker_id). A broker reaches no other customer.
// ---------------------------------------------------------------------------

/** The broker records of this login (one at most). */
function brokerIdsOf(q: Queryable, userId: string) {
  return q.select({ id: brokers.id }).from(brokers).where(eq(brokers.userId, userId));
}

/** The customer is this broker's client. */
function clientOf(q: Queryable, userId: string): SQL {
  return inArray(customers.brokerId, brokerIdsOf(q, userId));
}

/**
 * What keeps a guest record from being deleted (guest-delete.ts): its trips
 * and leads (hidden ones too), the emails and texts written to them, an
 * unsubscribe or a STOP, a yes to texts, its login's place on an owner's
 * team, and whose client they are. Null when there's no such record.
 */
export async function guestHistory(q: Queryable, customerId: string): Promise<GuestHistory | null> {
  if (!isUuid(customerId)) return null;
  const [row] = await q
    .select({
      tripsOrLeads: sql<boolean>`(
        EXISTS (SELECT 1 FROM trip t WHERE t.customer_id = ${customers.id})
        OR EXISTS (SELECT 1 FROM inquiry i WHERE i.customer_id = ${customers.id})
      )`,
      // The welcome email aside: getting marketing email keeps nobody (guest-delete.ts).
      messages: sql<boolean>`EXISTS (SELECT 1 FROM message m
        WHERE m.customer_id = ${customers.id} AND m.template <> 'guest.welcome')`,
      optedOut: sql<boolean>`(${hasUnsubscribedSql()} OR ${customers.smsOptedOutAt} IS NOT NULL)`,
      agreedToTexts: sql<boolean>`${customers.smsConsentAt} IS NOT NULL`,
      ownerTeam: onOwnerTeamSql(customers.userId),
      clientOf: brokers.name,
    })
    .from(customers)
    .leftJoin(brokers, eq(brokers.id, customers.brokerId))
    .where(eq(customers.id, customerId))
    .limit(1);
  return row ?? null;
}

/** Which of these customers are this broker's clients. */
export async function clientIdsOf(
  q: Queryable,
  userId: string,
  customerIds: readonly string[]
): Promise<Set<string>> {
  const ids = customerIds.filter(isUuid);
  if (ids.length === 0) return new Set();
  const rows = await q
    .select({ id: customers.id })
    .from(customers)
    .where(and(inArray(customers.id, ids), clientOf(q, userId)));
  return new Set(rows.map((r) => r.id));
}

/**
 * The outside broker record a broker's new client is linked to: theirs, when
 * it isn't a team record. Null for a login with none.
 */
export async function getOwnBrokerRecord(
  q: Queryable,
  userId: string
): Promise<{ id: string; name: string; isActive: boolean } | null> {
  const [row] = await q
    .select({ id: brokers.id, name: brokers.name, isActive: brokers.isActive })
    .from(brokers)
    .where(and(eq(brokers.userId, userId), eq(brokers.isTeam, false)))
    .limit(1);
  return row ?? null;
}

/** A broker who takes clients now: a broker (isBrokerSql), active, whose login is a broker's and active. */
interface WorkingBroker {
  brokerId: string;
  userId: string;
  name: string;
  /** Their usual rate, a share of the trip price; null when they have none (they earn nothing). */
  rateBps: number | null;
}

/** The broker joined to its login (users), when it takes clients now. */
const takesClients = and(
  isBrokerSql,
  eq(brokers.isActive, true),
  sql`'broker' = ANY(string_to_array(${users.role}, ','))`,
  sql`${users.banned} IS NOT TRUE`
);

const workingBrokerColumns = {
  brokerId: brokers.id,
  userId: users.id,
  name: users.name,
  email: users.email,
  rateBps: brokers.defaultCommissionBps,
};

function toWorkingBroker(row: {
  brokerId: string;
  userId: string;
  name: string;
  email: string;
  rateBps: number | null;
}): WorkingBroker {
  return {
    brokerId: row.brokerId,
    userId: row.userId,
    name: row.name.trim() || row.email,
    rateBps: row.rateBps,
  };
}

/**
 * The guest's broker, while new trips and leads for them go to that broker
 * (takesClients). Null for KOS's own guest, and for a client whose broker
 * can't take work now.
 */
export async function getClientBroker(
  q: Queryable,
  customerId: string
): Promise<WorkingBroker | null> {
  if (!isUuid(customerId)) return null;
  const [row] = await q
    .select(workingBrokerColumns)
    .from(customers)
    .innerJoin(brokers, eq(brokers.id, customers.brokerId))
    .innerJoin(users, eq(users.id, brokers.userId))
    .where(and(eq(customers.id, customerId), takesClients))
    .limit(1);
  return row ? toWorkingBroker(row) : null;
}

/** getClientBroker for several guests at once: by customer id, only those with one. */
export async function getClientBrokers(
  q: Queryable,
  customerIds: readonly string[]
): Promise<Map<string, WorkingBroker>> {
  const ids = [...new Set(customerIds.filter(isUuid))];
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({ customerId: customers.id, ...workingBrokerColumns })
    .from(customers)
    .innerJoin(brokers, eq(brokers.id, customers.brokerId))
    .innerJoin(users, eq(users.id, brokers.userId))
    .where(and(inArray(customers.id, ids), takesClients));
  return new Map(rows.map((r) => [r.customerId, toWorkingBroker(r)]));
}

/** Every broker a client may be moved to (takesClients), by name. */
export async function listWorkingBrokers(q: Queryable): Promise<WorkingBroker[]> {
  const rows = await q
    .select(workingBrokerColumns)
    .from(brokers)
    .innerJoin(users, eq(users.id, brokers.userId))
    .where(takesClients);
  return rows.map(toWorkingBroker).sort((a, b) => a.name.localeCompare(b.name));
}

/** The broker record a client may be moved to (takesClients), or null. */
export async function getWorkingBroker(
  q: Queryable,
  brokerId: string
): Promise<WorkingBroker | null> {
  if (!isUuid(brokerId)) return null;
  const [row] = await q
    .select(workingBrokerColumns)
    .from(brokers)
    .innerJoin(users, eq(users.id, brokers.userId))
    .where(and(eq(brokers.id, brokerId), takesClients))
    .limit(1);
  return row ? toWorkingBroker(row) : null;
}

/**
 * For pickers (the trip composer): matches the email, the phone digits or
 * the name, the last changed first. `clientsOf` (a broker's user id) keeps it
 * to their own clients; for the team (null), each one carries their broker
 * (getClientBroker), whom their new trips go to, and whether they are only an
 * address on the mailing list (listOnlySql). Those come after every guest, so
 * an imported list never pushes a guest off the ten shown.
 */
export async function searchCustomers(
  q: Queryable,
  text: string,
  clientsOf: string | null
): Promise<CustomerOption[]> {
  const match = textFilter(text);
  if (!match) return [];
  const where = clientsOf === null ? match : and(match, clientOf(q, clientsOf));
  // Named, so the order reads the column rather than working it out again.
  const listOnly = listOnlySql().as("list_only");
  const rows = await q
    .select({
      id: customers.id,
      name: customers.name,
      email: customers.email,
      phone: customers.phone,
      canText: sql<boolean>`(
        ${customers.phone} IS NOT NULL
        AND ${customers.smsConsentAt} IS NOT NULL
        AND ${customers.smsOptedOutAt} IS NULL
      )`,
      listOnly,
    })
    .from(customers)
    .where(where)
    .orderBy(listOnly, desc(customers.updatedAt))
    .limit(10);
  // A broker's own clients are just that, however KOS first heard of them.
  if (clientsOf !== null) return rows.map(({ listOnly: _, ...client }) => client);
  const brokersOf = await getClientBrokers(
    q,
    rows.map((r) => r.id)
  );
  return rows.map((r) => ({ ...r, broker: clientBrokerOption(brokersOf.get(r.id)) }));
}

/** A guest's broker as the team's composer shows it. */
export function clientBrokerOption(b: WorkingBroker | null | undefined): ClientBrokerOption | null {
  return b ? { userId: b.userId, name: b.name, rateBps: b.rateBps } : null;
}
