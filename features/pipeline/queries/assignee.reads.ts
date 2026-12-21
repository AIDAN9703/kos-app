import { and, eq, exists, inArray, or } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { brokers, inquiries, trips, users } from "@/database/schema";
import { isBrokerSql } from "@/features/commissions/queries/brokers.reads";
import { getClientBroker, getClientBrokers } from "@/features/customers/queries/customers.reads";
import { claimsTrips, holdsAdminPortal, parseRoles } from "@/shared/lib/auth/permissions";
import { isUuid } from "@/shared/lib/utils/general-utils";

/** A login as a trip's or a lead's assignee. */
export interface AssigneeFacts {
  userId: string;
  name: string;
  /**
   * The KOS team, who may be given any guest's work: their roles take trips
   * (trip:claim, TRIP_CLAIM_ROLES: admins, super admins and Operations) and their
   * login isn't deactivated.
   */
  takesWork: boolean;
  /**
   * Their outside broker record, which earns the commission on what is
   * assigned to them; null for the staff (isBrokerSql).
   */
  brokerId: string | null;
}

/** Null when there's no such login. */
export async function getAssigneeFacts(
  q: Queryable,
  userId: string
): Promise<AssigneeFacts | null> {
  if (!isUuid(userId)) return null;
  const [row] = await q
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      banned: users.banned,
      brokerId: brokers.id,
    })
    .from(users)
    .leftJoin(brokers, and(eq(brokers.userId, users.id), eq(brokers.isTeam, false)))
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return null;
  const roles = parseRoles(row.role);
  return {
    userId: row.id,
    name: row.name.trim() || row.email,
    takesWork: row.banned !== true && claimsTrips(roles),
    brokerId: holdsAdminPortal(roles) ? null : row.brokerId,
  };
}

/**
 * A lead's trip stays with the lead's assignee while they may have it: the
 * team (takesWork), or the guest's broker now. Not a broker the guest has
 * since left.
 */
export async function keepsLeadTrip(
  q: Queryable,
  customerId: string,
  userId: string
): Promise<boolean> {
  if ((await getAssigneeFacts(q, userId))?.takesWork) return true;
  return (await getClientBroker(q, customerId))?.userId === userId;
}

/** Which of these logins are brokers (isBrokerSql): the admin lists' "Broker" tag. */
export async function brokerAssignees(
  q: Queryable,
  userIds: readonly string[]
): Promise<Set<string>> {
  const ids = [...new Set(userIds.filter(isUuid))];
  if (ids.length === 0) return new Set();
  const rows = await q
    .select({ id: users.id })
    .from(users)
    .innerJoin(brokers, eq(brokers.userId, users.id))
    .where(and(inArray(users.id, ids), isBrokerSql));
  return new Set(rows.map((r) => r.id));
}

/** The brokers (isBrokerSql) with a trip or a lead assigned to them, by name: the Assigned filter. */
export async function listBrokersWithWork(
  q: Queryable
): Promise<{ userId: string; name: string }[]> {
  const rows = await q
    .select({ userId: users.id, name: users.name, email: users.email })
    .from(users)
    .innerJoin(brokers, eq(brokers.userId, users.id))
    .where(
      and(
        isBrokerSql,
        or(
          exists(q.select({ id: trips.id }).from(trips).where(eq(trips.staffUserId, users.id))),
          exists(
            q
              .select({ id: inquiries.id })
              .from(inquiries)
              .where(eq(inquiries.staffUserId, users.id))
          )
        )
      )
    );
  return rows
    .map((r) => ({ userId: r.userId, name: r.name.trim() || r.email }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Each trip's and lead's guest's broker while they take work
 * (getClientBroker), by "trip:<id>" or "lead:<id>": who the admin lists'
 * assign menu offers besides the admins.
 */
export async function clientBrokersOfRows(
  q: Queryable,
  rows: { tripIds: readonly string[]; leads: readonly { id: string; customerId: string }[] }
): Promise<Map<string, { userId: string; name: string }>> {
  const tripIds = rows.tripIds.filter(isUuid);
  const tripGuests =
    tripIds.length === 0
      ? []
      : await q
          .select({ id: trips.id, customerId: trips.customerId })
          .from(trips)
          .where(inArray(trips.id, tripIds));
  const keyed = [
    ...tripGuests.map((t) => ({ key: `trip:${t.id}`, customerId: t.customerId })),
    ...rows.leads.map((l) => ({ key: `lead:${l.id}`, customerId: l.customerId })),
  ];
  const brokersOf = await getClientBrokers(
    q,
    keyed.map((k) => k.customerId)
  );
  const found = new Map<string, { userId: string; name: string }>();
  for (const k of keyed) {
    const b = brokersOf.get(k.customerId);
    if (b) found.set(k.key, { userId: b.userId, name: b.name });
  }
  return found;
}
