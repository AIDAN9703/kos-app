import { asc, desc, eq, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, users } from "@/database/schema";
import { hasAdminRole, parseRoles } from "@/shared/lib/auth/permissions";

/**
 * WHERE clause on a broker record joined to its login (users): a broker,
 * an outside record whose login isn't an admin's. Only a broker has clients
 * and earns commission; the team, admins included, never does (B41).
 */
export const isBrokerSql: SQL = sql`(NOT ${brokers.isTeam} AND NOT (string_to_array(coalesce(${users.role}, ''), ',') && ARRAY['admin', 'superadmin']))`;

/** The active broker records: the team first, then by name. */
export async function listBrokers(q: Queryable): Promise<
  {
    id: string;
    name: string;
    userId: string | null;
    isTeam: boolean;
    /** Their login is an admin's or a super admin's (never a broker: isBrokerSql). */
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
    .orderBy(desc(brokers.isTeam), asc(brokers.name), asc(brokers.id));
  return rows.map(({ role, ...b }) => ({
    ...b,
    loginIsAdmin: role !== null && hasAdminRole(parseRoles(role)),
  }));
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

/** The login is an admin or a super admin: on the team, so their broker record never earns (isBrokerSql). */
export async function loginIsAdmin(q: Queryable, userId: string): Promise<boolean> {
  const [row] = await q.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return hasAdminRole(parseRoles(row?.role));
}

/** What a new broker row copies from the user's account. */
export async function getUserContact(
  q: Queryable,
  userId: string
): Promise<{
  name: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
} | null> {
  const [row] = await q
    .select({
      name: users.name,
      firstName: users.firstName,
      lastName: users.lastName,
      email: users.email,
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

const brokerColumns = {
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
