import { count, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { customers, users } from "@/database/schema";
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

/** For pickers (the trip composer): matches the email, the phone digits or the name. */
export async function searchCustomers(
  q: Queryable,
  text: string,
  limit = 10
): Promise<CustomerOption[]> {
  const where = textFilter(text);
  if (!where) return [];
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

/** The customers list, most recently changed first. `page` starts at 1. */
export async function listCustomers(
  q: Queryable,
  f: { text?: string; page: number; pageSize: number }
): Promise<{ rows: CustomerRow[]; total: number }> {
  const where = textFilter(f.text);
  const pageSize = Math.max(1, Math.min(f.pageSize, 200));
  const offset = (Math.max(1, f.page) - 1) * pageSize;
  const rows = await q
    .select()
    .from(customers)
    .where(where)
    .orderBy(desc(customers.updatedAt), desc(customers.id))
    .limit(pageSize)
    .offset(offset);
  const [{ total }] = await q.select({ total: count() }).from(customers).where(where);
  return { rows, total };
}
