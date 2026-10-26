import { asc, desc, eq } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, users } from "@/database/schema";

/** The active brokers, for "brought by" pickers: the team first, then by name. */
export async function listBrokers(q: Queryable): Promise<
  {
    id: string;
    name: string;
    userId: string | null;
    isTeam: boolean;
    defaultCommissionBps: number | null;
  }[]
> {
  return q
    .select({
      id: brokers.id,
      name: brokers.name,
      userId: brokers.userId,
      isTeam: brokers.isTeam,
      defaultCommissionBps: brokers.defaultCommissionBps,
    })
    .from(brokers)
    .where(eq(brokers.isActive, true))
    .orderBy(desc(brokers.isTeam), asc(brokers.name), asc(brokers.id));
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
  payoutMethod: "STRIPE" | "ZELLE" | null;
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
  payoutMethod: brokers.payoutMethod,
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
