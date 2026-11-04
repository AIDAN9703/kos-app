import {
  and,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  isNull,
  ne,
  notExists,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, customers, inquiries, trips, users } from "@/database/schema";
import { normalizeEmail, phoneDigits } from "@/shared/domain/contact";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { CustomerOption, CustomerRow } from "../customer.types";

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
 * Shared with setSmsOptOutByPhone.
 */
export function phoneDigitsMatch(digits: string): SQL {
  const stored = sql`regexp_replace(coalesce(${customers.phone}, ''), '\\D', '', 'g')`;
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

/** The Better Auth user fields that decide linking: only a verified email links (section 9). */
export interface UserContact {
  id: string;
  email: string;
  emailVerified: boolean;
  name: string;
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
// A broker's own clients: the customers on trips or leads assigned to them,
// or on trips they brought in. A broker reaches no other customer.
// ---------------------------------------------------------------------------

/** The broker records of this login (one at most). */
function brokerIdsOf(q: Queryable, userId: string) {
  return q.select({ id: brokers.id }).from(brokers).where(eq(brokers.userId, userId));
}

/** The trip is this broker's: assigned to them, or brought in by them. */
function theirTrip(q: Queryable, userId: string): SQL {
  return or(
    eq(trips.staffUserId, userId),
    inArray(trips.broughtByBrokerId, brokerIdsOf(q, userId))
  )!;
}

/** The customer is this broker's client: a trip or a lead on them is theirs. */
function clientOf(q: Queryable, userId: string): SQL {
  return or(
    exists(
      q
        .select({ one: sql`1` })
        .from(trips)
        .where(and(eq(trips.customerId, customers.id), theirTrip(q, userId)))
    ),
    exists(
      q
        .select({ one: sql`1` })
        .from(inquiries)
        .where(and(eq(inquiries.customerId, customers.id), eq(inquiries.staffUserId, userId)))
    )
  )!;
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
 * The customer is this broker's client and no one else's: every trip and
 * lead on them is theirs (a trip nobody has yet is KOS's).
 */
export async function isOnlyClientOf(
  q: Queryable,
  userId: string,
  customerId: string
): Promise<boolean> {
  if (!isUuid(customerId)) return false;
  const someoneElsesTrip = and(
    or(isNull(trips.staffUserId), ne(trips.staffUserId, userId)),
    or(isNull(trips.broughtByBrokerId), notInArray(trips.broughtByBrokerId, brokerIdsOf(q, userId)))
  );
  const someoneElsesLead = or(isNull(inquiries.staffUserId), ne(inquiries.staffUserId, userId));
  const [row] = await q
    .select({ id: customers.id })
    .from(customers)
    .where(
      and(
        eq(customers.id, customerId),
        clientOf(q, userId),
        notExists(
          q
            .select({ one: sql`1` })
            .from(trips)
            .where(and(eq(trips.customerId, customers.id), someoneElsesTrip))
        ),
        notExists(
          q
            .select({ one: sql`1` })
            .from(inquiries)
            .where(and(eq(inquiries.customerId, customers.id), someoneElsesLead))
        )
      )
    )
    .limit(1);
  return row !== undefined;
}

/**
 * For pickers (the trip composer): matches the email, the phone digits or
 * the name. `clientsOf` (a broker's user id) keeps it to their own clients.
 */
export async function searchCustomers(
  q: Queryable,
  text: string,
  clientsOf: string | null,
  limit = 10
): Promise<CustomerOption[]> {
  const match = textFilter(text);
  if (!match) return [];
  const where = clientsOf === null ? match : and(match, clientOf(q, clientsOf));
  return q
    .select({
      id: customers.id,
      name: customers.name,
      email: customers.email,
      phone: customers.phone,
    })
    .from(customers)
    .where(where)
    .orderBy(desc(customers.updatedAt))
    .limit(Math.max(1, Math.min(limit, 50)));
}
