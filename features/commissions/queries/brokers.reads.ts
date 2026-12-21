import { and, asc, desc, eq, isNull, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, commissions, customers, users } from "@/database/schema";
import {
  holdsAdminPortal,
  parseRoles,
  PORTAL_ROLES,
  type Role,
} from "@/shared/lib/auth/permissions";
import { holdsAnyRoleSql } from "@/shared/lib/auth/role-sql";

/**
 * WHERE clause on a broker record joined to its login (users): a broker,
 * an outside record whose login isn't the staff's (a role that opens the
 * admin portal, PORTAL_ROLES: admins, super admins, Operations, Finance, Marketing). Only a broker
 * has clients and earns commission; the team never does (B41).
 */
export const isBrokerSql: SQL = sql`(NOT ${brokers.isTeam} AND NOT ${holdsAnyRoleSql(users.role, PORTAL_ROLES)})`;

/** The active broker records, by name. */
export async function listBrokers(q: Queryable): Promise<
  {
    id: string;
    name: string;
    userId: string | null;
    isTeam: boolean;
    /** Their login is the staff's: it opens the admin portal (never a broker: isBrokerSql). */
    loginIsAdmin: boolean;
    defaultCommissionBps: number | null;
  }[]
> {
  const rows = await q
    .select({
      id: brokers.id,
      name: brokers.name,
      userId: brokers.userId,
      isTeam: brokers.isTeam,
      role: users.role,
      defaultCommissionBps: brokers.defaultCommissionBps,
    })
    .from(brokers)
    .leftJoin(users, eq(users.id, brokers.userId))
    .where(eq(brokers.isActive, true))
    .orderBy(asc(brokers.name), asc(brokers.id));
  return rows.map(({ role, ...b }) => ({
    ...b,
    loginIsAdmin: role !== null && holdsAdminPortal(parseRoles(role)),
  }));
}

/** The login with this email (any case), with its roles, whether it's deactivated and whether its email is confirmed, or null. */
export async function findLoginByEmail(
  q: Queryable,
  email: string
): Promise<{ id: string; roles: Role[]; deactivated: boolean; emailVerified: boolean } | null> {
  const [row] = await q
    .select({
      id: users.id,
      role: users.role,
      banned: users.banned,
      emailVerified: users.emailVerified,
    })
    .from(users)
    .where(sql`lower(${users.email}) = ${email.trim().toLowerCase()}`)
    .limit(1);
  return row
    ? {
        id: row.id,
        roles: parseRoles(row.role),
        deactivated: Boolean(row.banned),
        emailVerified: row.emailVerified,
      }
    : null;
}

/**
 * An outside broker record with no login and this email (any case), the
 * active one first, then the oldest: the one a new broker login takes over.
 * A team record is payroll history and is never taken over.
 */
export async function findLoginlessBrokerByEmail(
  q: Queryable,
  email: string
): Promise<{ id: string } | null> {
  const [row] = await q
    .select({ id: brokers.id })
    .from(brokers)
    .where(
      and(
        isNull(brokers.userId),
        eq(brokers.isTeam, false),
        sql`lower(btrim(${brokers.email})) = ${email.trim().toLowerCase()}`
      )
    )
    .orderBy(desc(brokers.isActive), asc(brokers.createdAt), asc(brokers.id))
    .limit(1);
  return row ?? null;
}

/**
 * What keeps a broker record: its commissions (any status, cancelled ones
 * too: commission.broker_id restricts) and its clients (customer.broker_id).
 */
export async function brokerHistory(
  q: Queryable,
  brokerId: string
): Promise<{ commissions: number; clients: number }> {
  const { rows } = await q.execute<{ commissions: number; clients: number }>(sql`
    select (select count(*) from ${commissions} where ${commissions.brokerId} = ${brokerId})::int as commissions,
      (select count(*) from ${customers} where ${customers.brokerId} = ${brokerId})::int as clients`);
  return { commissions: Number(rows[0]?.commissions ?? 0), clients: Number(rows[0]?.clients ?? 0) };
}

/** The broker row linked to a user (one at most: broker.user_id is unique). */
export async function findBrokerByUser(
  q: Queryable,
  userId: string
): Promise<{ id: string; isActive: boolean } | null> {
  const [row] = await q
    .select({ id: brokers.id, isActive: brokers.isActive })
    .from(brokers)
    .where(eq(brokers.userId, userId));
  return row ?? null;
}

/** The login is the staff's (it opens the admin portal): on the team, so their broker record never earns (isBrokerSql). */
export async function loginIsAdmin(q: Queryable, userId: string): Promise<boolean> {
  return holdsAdminPortal(await loginRoles(q, userId));
}

/** The roles a login holds now (none when there's no such login). */
export async function loginRoles(q: Queryable, userId: string): Promise<Role[]> {
  const [row] = await q.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return row ? parseRoles(row.role) : [];
}

/** What a new broker row copies from the user's account, and whether its email is confirmed. */
export async function getUserContact(
  q: Queryable,
  userId: string
): Promise<{
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  emailVerified: boolean;
  phone: string | null;
} | null> {
  const [row] = await q
    .select({
      name: users.name,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
      emailVerified: users.emailVerified,
      phone: users.phoneNumber,
    })
    .from(users)
    .where(eq(users.id, userId));
  return row ?? null;
}

export interface BrokerRecord {
  id: string;
  userId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  isTeam: boolean;
  defaultCommissionBps: number | null;
  zelleContact: string | null;
  isActive: boolean;
  notes: string | null;
  createdAt: Date;
}

/** A broker record's columns (getBroker, lockBroker). */
export const brokerColumns = {
  id: brokers.id,
  userId: brokers.userId,
  name: brokers.name,
  email: brokers.email,
  phone: brokers.phone,
  isTeam: brokers.isTeam,
  defaultCommissionBps: brokers.defaultCommissionBps,
  zelleContact: brokers.zelleContact,
  isActive: brokers.isActive,
  notes: brokers.notes,
  createdAt: brokers.createdAt,
};

/** One broker record, by its id. */
export async function getBroker(q: Queryable, id: string): Promise<BrokerRecord | null> {
  const [row] = await q.select(brokerColumns).from(brokers).where(eq(brokers.id, id));
  return row ?? null;
}

/** The broker record linked to a login, active or not. */
export async function getBrokerOfUser(q: Queryable, userId: string): Promise<BrokerRecord | null> {
  const [row] = await q.select(brokerColumns).from(brokers).where(eq(brokers.userId, userId));
  return row ?? null;
}
