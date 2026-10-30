import { and, asc, desc, eq, gte, inArray, isNull, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import type { CaptainStatus } from "@/database/types";
import {
  boats,
  brokers,
  captainProfiles,
  commissions,
  crewProfiles,
  customers,
  inquiries,
  ownerAccountInvites,
  ownerAccountMembers,
  ownerAccounts,
  tripBoats,
  tripLines,
  trips,
  users,
} from "@/database/schema";
import {
  BOOKED_STAGES,
  OPEN_STAGES,
  type InquiryStatus,
  type OwnerApproval,
  type OwnerDeclineReason,
  type TripStage,
} from "@/shared/domain/values";
import { tripTotalCents } from "@/shared/money";
import { ownerDateTakenAtSql } from "@/features/trips/queries/trip-sql";
import type {
  PeopleFilter,
  PeoplePill,
  PersonFacts,
  PersonIdLookup,
  PersonKind,
} from "../domain/people";

/**
 * People reads (PORTALS 9.6). The list is one union over customer (joined to
 * its login), the logins with no customer, the broker records with no login
 * and the owner records. Each row's role facts are worked out here, once, so
 * the pills filter on the same facts the chips show:
 * - Staff: the admin role. Broker: the broker role, or a broker record.
 * - Owner: in an owner other than KOS fleet, or an owner record.
 * - Guest: a customer with trips or leads, or a login with no other role.
 * - Everyone is people only: the owner records (the businesses KOS pays) are
 *   the Owners pill's rows, and nobody else's. A login that is only in an
 *   owner (the owner portal) is a person like any other, with the Owner chip.
 */

export interface PeopleListFilters {
  text?: string;
  pill: PeoplePill | null;
  only: PeopleFilter[];
  page: number;
  pageSize: number;
}

/** `%text%` for ILIKE, with the user's own % and _ taken literally. */
function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

function textCondition(text: string | undefined): SQL | null {
  const t = text?.trim();
  if (!t) return null;
  const pattern = likeContains(t);
  const digits = t.replace(/\D/g, "");
  const phone =
    digits.length >= 3
      ? sql` OR regexp_replace(coalesce(phone, ''), '\\D', '', 'g') LIKE ${`%${digits}%`}`
      : sql``;
  return sql`(coalesce(name, '') ILIKE ${pattern} OR coalesce(email, '') ILIKE ${pattern}
    OR coalesce(extra, '') ILIKE ${pattern}${phone})`;
}

function pillCondition(pill: PeoplePill | null): SQL {
  switch (pill) {
    case "guest":
      return sql`guest`;
    case "owner":
      return sql`kind = 'owner'`;
    case "crew":
      return sql`(captain OR crew)`;
    case "broker":
      return sql`broker`;
    case "staff":
      return sql`(has_login AND (staff OR broker) AND kind IN ('customer', 'login'))`;
    default:
      // Everyone: people only. The owner records are the Owners pill's.
      return sql`kind <> 'owner'`;
  }
}

const FILTER_SQL: Record<PeopleFilter, SQL> = {
  emailOk: sql`email_ok`,
  textsOk: sql`texts_ok`,
  hasLogin: sql`(has_login AND kind IN ('customer', 'login'))`,
  deactivated: sql`deactivated`,
};

/** The union, with each row's facts. Selects from nothing outside it. */
const PEOPLE_UNION = sql`
  WITH u AS (
    SELECT u.id, u.name, u.first_name, u.last_name, u.email, u.phone_number, u.profile_image,
      coalesce(u.banned, false) AS banned,
      'admin' = ANY(string_to_array(u.role, ',')) AS r_admin,
      'broker' = ANY(string_to_array(u.role, ',')) AS r_broker,
      'captain' = ANY(string_to_array(u.role, ',')) AS r_captain,
      'crew' = ANY(string_to_array(u.role, ',')) AS r_crew,
      EXISTS (
        SELECT 1 FROM owner_account_member m
        JOIN owner_account oa ON oa.id = m.owner_account_id
        WHERE m.user_id = u.id AND NOT oa.is_house
      ) AS owner_member,
      (SELECT b.id FROM broker b WHERE b.user_id = u.id) AS broker_id,
      greatest(u.updated_at, (SELECT max(s.updated_at) FROM session s WHERE s.user_id = u.id)) AS active_at
    FROM "user" u
  ),
  p AS (
    SELECT 'customer'::text AS kind, c.id, c.id AS customer_id, u.id AS user_id, u.broker_id,
      c.name, c.email, coalesce(c.phone, u.phone_number) AS phone, u.profile_image AS image,
      c.company AS extra,
      u.id IS NOT NULL AS has_login,
      coalesce(u.banned, false) AS deactivated,
      coalesce(u.r_admin, false) AS staff,
      coalesce(u.r_broker, false) AS broker,
      coalesce(u.owner_member, false) AS owner,
      coalesce(u.r_captain, false) AS captain,
      coalesce(u.r_crew, false) AS crew,
      (EXISTS (SELECT 1 FROM trip t WHERE t.customer_id = c.id AND NOT t.hidden_until_paid)
        OR EXISTS (SELECT 1 FROM inquiry i WHERE i.customer_id = c.id)) AS dealings,
      false AS is_house,
      (c.marketing_consent_at IS NOT NULL
        AND (c.marketing_unsubscribed_at IS NULL OR c.marketing_unsubscribed_at < c.marketing_consent_at)) AS email_ok,
      (c.sms_consent_at IS NOT NULL AND c.sms_opted_out_at IS NULL) AS texts_ok,
      greatest(c.updated_at, u.active_at,
        (SELECT max(t.updated_at) FROM trip t WHERE t.customer_id = c.id AND NOT t.hidden_until_paid),
        (SELECT max(i.updated_at) FROM inquiry i WHERE i.customer_id = c.id)) AS active_at
    FROM customer c
    LEFT JOIN u ON u.id = c.user_id
    UNION ALL
    SELECT 'login', u.id, NULL, u.id, u.broker_id,
      coalesce(nullif(btrim(u.name), ''), nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), ''),
      u.email, u.phone_number, u.profile_image, NULL,
      true, u.banned, u.r_admin, u.r_broker, u.owner_member, u.r_captain, u.r_crew,
      false, false, false, false, u.active_at
    FROM u
    WHERE NOT EXISTS (SELECT 1 FROM customer c WHERE c.user_id = u.id)
    UNION ALL
    SELECT 'broker', b.id, NULL, NULL, b.id, b.name, b.email, b.phone, NULL, NULL,
      false, NOT b.is_active, false, true, false, false, false,
      false, false, false, false,
      greatest(b.updated_at, (SELECT max(cm.updated_at) FROM commission cm WHERE cm.broker_id = b.id))
    FROM broker b
    WHERE b.user_id IS NULL
    UNION ALL
    SELECT 'owner', oa.id, NULL, NULL, NULL, oa.name, oa.contact_email, oa.contact_phone, NULL, NULL,
      EXISTS (SELECT 1 FROM owner_account_member m WHERE m.owner_account_id = oa.id), false,
      false, false, true, false, false,
      false, oa.is_house, false, false,
      greatest(oa.updated_at,
        (SELECT max(tb.updated_at) FROM trip_boat tb WHERE tb.owner_account_id = oa.id),
        (SELECT max(op.created_at) FROM owner_payout op WHERE op.owner_account_id = oa.id))
    FROM owner_account oa
  ),
  listed AS (
    SELECT p.*,
      (p.kind IN ('customer', 'login')
        AND (p.dealings OR NOT (p.staff OR p.broker OR p.owner OR p.captain OR p.crew))) AS guest
    FROM p
  )`;

interface PeopleRow extends Record<string, unknown> {
  kind: PersonKind;
  id: string;
  customer_id: string | null;
  user_id: string | null;
  broker_id: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  image: string | null;
  has_login: boolean;
  deactivated: boolean;
  staff: boolean;
  broker: boolean;
  owner: boolean;
  captain: boolean;
  crew: boolean;
  guest: boolean;
  is_house: boolean;
  active_at: Date | string | null;
  total: number;
}

const toDate = (v: Date | string | null): Date | null =>
  v === null ? null : v instanceof Date ? v : new Date(v);

/**
 * One page of the People list, most recent activity first (the Owners pill
 * puts KOS fleet first). `page` starts at 1.
 */
export async function listPeople(
  q: Queryable,
  f: PeopleListFilters
): Promise<{ rows: PersonFacts[]; total: number }> {
  const pageSize = Math.max(1, Math.min(f.pageSize, 200));
  const offset = (Math.max(1, f.page) - 1) * pageSize;
  const conditions = [
    textCondition(f.text),
    pillCondition(f.pill),
    ...f.only.map((key) => FILTER_SQL[key]),
  ].filter((c): c is SQL => c !== null);
  const where = conditions.length > 0 ? sql`WHERE ${sql.join(conditions, sql` AND `)}` : sql``;
  const order =
    f.pill === "owner"
      ? sql`ORDER BY is_house DESC, active_at DESC NULLS LAST, lower(name), id`
      : sql`ORDER BY active_at DESC NULLS LAST, lower(name), id`;

  const { rows } = await q.execute<PeopleRow>(sql`
    ${PEOPLE_UNION}
    SELECT listed.*, (count(*) OVER ())::int AS total
    FROM listed
    ${where}
    ${order}
    LIMIT ${pageSize} OFFSET ${offset}`);

  let total = rows[0]?.total ?? 0;
  // Past the last page: no rows to read the count from.
  if (rows.length === 0 && offset > 0) {
    const counted = await q.execute<{ n: number }>(sql`
      ${PEOPLE_UNION}
      SELECT count(*)::int AS n FROM listed ${where}`);
    total = counted.rows[0]?.n ?? 0;
  }

  return {
    total: Number(total),
    rows: rows.map(
      (r): PersonFacts => ({
        kind: r.kind,
        id: r.id,
        customerId: r.customer_id,
        userId: r.user_id,
        brokerId: r.broker_id,
        name: r.name ?? "",
        email: r.email,
        phone: r.phone,
        image: r.image,
        hasLogin: r.has_login,
        deactivated: r.deactivated,
        staff: r.staff,
        broker: r.broker,
        owner: r.owner,
        captain: r.captain,
        crew: r.crew,
        guest: r.guest,
        isHouse: r.is_house,
        lastActivityAt: toDate(r.active_at),
      })
    ),
  };
}

// ── The numbers each pill shows ─────────────────────────────────────────────

export interface GuestNumbers {
  /** Booked trips: Reserved, Confirmed, Completed. */
  trips: number;
  bookedCents: number;
  /** The latest booked trip that has started. */
  lastTripAt: Date | null;
}

/** For the Guests pill: booked trips, their value, and the last one, per customer. */
export async function guestNumbers(
  q: Queryable,
  customerIds: string[],
  now: Date
): Promise<Map<string, GuestNumbers>> {
  const out = new Map<string, GuestNumbers>();
  if (customerIds.length === 0) return out;
  const tripRows = await q
    .select({
      id: trips.id,
      customerId: trips.customerId,
      stage: trips.stage,
      firstStart: sql<Date | null>`(select min(tb.starts_at) from trip_boat tb
        where tb.trip_id = "trip"."id" and tb.removed_at is null)`.mapWith(
        (v: string | Date | null) => (v === null ? null : new Date(v))
      ),
    })
    .from(trips)
    .where(
      and(
        inArray(trips.customerId, customerIds),
        eq(trips.hiddenUntilPaid, false),
        inArray(trips.stage, [...BOOKED_STAGES])
      )
    );
  const lines =
    tripRows.length === 0
      ? []
      : await q
          .select({ tripId: tripLines.tripId, amountCents: tripLines.amountCents })
          .from(tripLines)
          .where(
            inArray(
              tripLines.tripId,
              tripRows.map((t) => t.id)
            )
          );
  const linesBy = new Map<string, { amountCents: number }[]>();
  for (const l of lines) linesBy.set(l.tripId, [...(linesBy.get(l.tripId) ?? []), l]);
  for (const t of tripRows) {
    const n = out.get(t.customerId) ?? { trips: 0, bookedCents: 0, lastTripAt: null };
    n.trips += 1;
    n.bookedCents += tripTotalCents(linesBy.get(t.id) ?? []);
    if (t.firstStart && t.firstStart.getTime() <= now.getTime()) {
      if (!n.lastTripAt || t.firstStart > n.lastTripAt) n.lastTripAt = t.firstStart;
    }
    out.set(t.customerId, n);
  }
  return out;
}

export interface OwnerNumbers {
  boats: number;
  payoutMethod: "STRIPE" | "ZELLE" | null;
  stripeReady: boolean;
  zelleContact: string | null;
  members: number;
  openInvites: number;
  /** The people on its team, owners before managers, then by when they joined. */
  people: string[];
}

/** For the Owners pill: boats, how they're paid, and who's on its team (or invited). */
export async function ownerNumbers(
  q: Queryable,
  ownerIds: string[],
  now: Date
): Promise<Map<string, OwnerNumbers>> {
  const out = new Map<string, OwnerNumbers>();
  if (ownerIds.length === 0) return out;
  const accounts = await q
    .select({
      id: ownerAccounts.id,
      payoutMethod: ownerAccounts.payoutMethod,
      zelleContact: ownerAccounts.zelleContact,
      stripeAccountId: ownerAccounts.stripeAccountId,
      stripePayoutsEnabled: ownerAccounts.stripePayoutsEnabled,
    })
    .from(ownerAccounts)
    .where(inArray(ownerAccounts.id, ownerIds));
  const boatCounts = await q
    .select({ id: boats.ownerAccountId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(boats)
    .where(inArray(boats.ownerAccountId, ownerIds))
    .groupBy(boats.ownerAccountId);
  // A name as the list shows a login's: the name, else first and last, else the email.
  const members = await q
    .select({
      id: ownerAccountMembers.ownerAccountId,
      name: sql<string>`coalesce(nullif(btrim(${users.name}), ''),
        nullif(btrim(concat_ws(' ', ${users.firstName}, ${users.lastName})), ''), ${users.email})`,
    })
    .from(ownerAccountMembers)
    .innerJoin(users, eq(users.id, ownerAccountMembers.userId))
    .where(inArray(ownerAccountMembers.ownerAccountId, ownerIds))
    // The role enum's order is OWNER, then MANAGER.
    .orderBy(
      asc(ownerAccountMembers.role),
      asc(ownerAccountMembers.createdAt),
      asc(ownerAccountMembers.id)
    );
  const inviteCounts = await q
    .select({ id: ownerAccountInvites.ownerAccountId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(ownerAccountInvites)
    .where(
      and(
        inArray(ownerAccountInvites.ownerAccountId, ownerIds),
        isNull(ownerAccountInvites.acceptedAt),
        sql`${ownerAccountInvites.expiresAt} > ${now}`
      )
    )
    .groupBy(ownerAccountInvites.ownerAccountId);
  const count = (rows: { id: string | null; n: number }[]) => new Map(rows.map((r) => [r.id, r.n]));
  const boatsBy = count(boatCounts);
  const invitesBy = count(inviteCounts);
  const peopleBy = new Map<string, string[]>();
  for (const m of members) peopleBy.set(m.id, [...(peopleBy.get(m.id) ?? []), m.name]);
  for (const a of accounts) {
    const people = peopleBy.get(a.id) ?? [];
    out.set(a.id, {
      boats: boatsBy.get(a.id) ?? 0,
      payoutMethod: a.payoutMethod,
      stripeReady: Boolean(a.stripeAccountId) && a.stripePayoutsEnabled,
      zelleContact: a.zelleContact,
      members: people.length,
      openInvites: invitesBy.get(a.id) ?? 0,
      people,
    });
  }
  return out;
}

export interface CrewNumbers {
  nextTripAt: Date | null;
  tripsThisMonth: number;
  licenseExpiresAt: Date | null;
}

/** For the Crew pill: the next trip they're on, how many this month, and the captain's license. */
export async function crewNumbers(
  q: Queryable,
  userIds: string[],
  window: { now: Date; monthStart: Date; monthEnd: Date }
): Promise<Map<string, CrewNumbers>> {
  const out = new Map<string, CrewNumbers>();
  if (userIds.length === 0) return out;
  const ids = sql.param(userIds);
  const { rows } = await q.execute<{
    user_id: string;
    next_at: Date | string | null;
    this_month: number;
  }>(sql`
    WITH work AS (
      SELECT tb.captain_user_id AS user_id, tb.starts_at
      FROM trip_boat tb JOIN trip t ON t.id = tb.trip_id
      WHERE tb.captain_user_id = ANY(${ids}::uuid[]) AND tb.removed_at IS NULL
        AND NOT t.hidden_until_paid AND t.stage IN ('QUOTED', 'RESERVED', 'CONFIRMED', 'COMPLETED')
      UNION ALL
      SELECT c.user_id, tb.starts_at
      FROM trip_boat_crew c JOIN trip_boat tb ON tb.id = c.trip_boat_id JOIN trip t ON t.id = tb.trip_id
      WHERE c.user_id = ANY(${ids}::uuid[]) AND tb.removed_at IS NULL
        AND NOT t.hidden_until_paid AND t.stage IN ('QUOTED', 'RESERVED', 'CONFIRMED', 'COMPLETED')
    )
    SELECT user_id,
      min(starts_at) FILTER (WHERE starts_at > ${window.now}) AS next_at,
      (count(*) FILTER (WHERE starts_at >= ${window.monthStart} AND starts_at < ${window.monthEnd}))::int AS this_month
    FROM work GROUP BY user_id`);
  const licenses = await q
    .select({ userId: captainProfiles.userId, expiry: captainProfiles.licenseExpiry })
    .from(captainProfiles)
    .where(inArray(captainProfiles.userId, userIds));
  const licenseBy = new Map(licenses.map((l) => [l.userId, l.expiry]));
  const workBy = new Map(rows.map((r) => [r.user_id, r]));
  for (const id of userIds) {
    const w = workBy.get(id);
    out.set(id, {
      nextTripAt: w?.next_at ? toDate(w.next_at) : null,
      tripsThisMonth: w?.this_month ?? 0,
      licenseExpiresAt: licenseBy.get(id) ?? null,
    });
  }
  return out;
}

export interface BrokerNumbers {
  isTeam: boolean;
  defaultCommissionBps: number | null;
  owedCents: number;
  paidThisYearCents: number;
}

/** For the Brokers pill: team or outside, their rate, and their commissions owed and paid this year. */
export async function brokerNumbers(
  q: Queryable,
  brokerIds: string[],
  yearStart: Date
): Promise<Map<string, BrokerNumbers>> {
  const out = new Map<string, BrokerNumbers>();
  if (brokerIds.length === 0) return out;
  const rows = await q
    .select({
      id: brokers.id,
      isTeam: brokers.isTeam,
      defaultCommissionBps: brokers.defaultCommissionBps,
    })
    .from(brokers)
    .where(inArray(brokers.id, brokerIds));
  const sums = await q
    .select({
      brokerId: commissions.brokerId,
      owed: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} = 'OWED'), 0)`.mapWith(
        Number
      ),
      paid: sql<number>`coalesce(sum(${commissions.amountCents}) filter (where ${commissions.status} = 'PAID' and ${commissions.paidAt} >= ${yearStart}), 0)`.mapWith(
        Number
      ),
    })
    .from(commissions)
    .where(inArray(commissions.brokerId, brokerIds))
    .groupBy(commissions.brokerId);
  const sumBy = new Map(sums.map((s) => [s.brokerId, s]));
  for (const r of rows) {
    out.set(r.id, {
      isTeam: r.isTeam,
      defaultCommissionBps: r.defaultCommissionBps,
      owedCents: sumBy.get(r.id)?.owed ?? 0,
      paidThisYearCents: sumBy.get(r.id)?.paid ?? 0,
    });
  }
  return out;
}

export interface StaffNumbers {
  admin: boolean;
  broker: boolean;
  openLeads: number;
  openTrips: number;
  twoFactor: boolean;
}

/** For the Staff pill: admin or broker, the open leads and trips assigned to them, and 2FA. */
export async function staffNumbers(
  q: Queryable,
  userIds: string[]
): Promise<Map<string, StaffNumbers>> {
  const out = new Map<string, StaffNumbers>();
  if (userIds.length === 0) return out;
  const people = await q
    .select({ id: users.id, role: users.role, twoFactor: users.twoFactorEnabled })
    .from(users)
    .where(inArray(users.id, userIds));
  const tripCounts = await q
    .select({ id: trips.staffUserId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(trips)
    .where(
      and(
        inArray(trips.staffUserId, userIds),
        inArray(trips.stage, [...OPEN_STAGES]),
        eq(trips.hiddenUntilPaid, false)
      )
    )
    .groupBy(trips.staffUserId);
  const leadCounts = await q
    .select({ id: inquiries.staffUserId, n: sql<number>`count(*)`.mapWith(Number) })
    .from(inquiries)
    .where(
      and(inArray(inquiries.staffUserId, userIds), inArray(inquiries.status, ["NEW", "REPLIED"]))
    )
    .groupBy(inquiries.staffUserId);
  const tripsBy = new Map(tripCounts.map((r) => [r.id, r.n]));
  const leadsBy = new Map(leadCounts.map((r) => [r.id, r.n]));
  for (const p of people) {
    const roles = (p.role ?? "").split(",").map((r) => r.trim());
    out.set(p.id, {
      admin: roles.includes("admin"),
      broker: roles.includes("broker"),
      openTrips: tripsBy.get(p.id) ?? 0,
      openLeads: leadsBy.get(p.id) ?? 0,
      twoFactor: p.twoFactor,
    });
  }
  return out;
}

// ── One person ──────────────────────────────────────────────────────────────

/** What an id from a link is: a customer, a user, a broker or an owner record (PORTALS 3.4). */
export async function findPersonIds(q: Queryable, id: string): Promise<PersonIdLookup> {
  const [customer] = await q
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.id, id));
  const [user] = await q
    .select({ id: users.id, customerId: customers.id })
    .from(users)
    .leftJoin(customers, eq(customers.userId, users.id))
    .where(eq(users.id, id));
  const [broker] = await q
    .select({ id: brokers.id, userId: brokers.userId, userCustomerId: customers.id })
    .from(brokers)
    .leftJoin(customers, eq(customers.userId, brokers.userId))
    .where(eq(brokers.id, id));
  const [owner] = await q
    .select({ id: ownerAccounts.id })
    .from(ownerAccounts)
    .where(eq(ownerAccounts.id, id));
  return {
    customer: customer ?? null,
    user: user ?? null,
    broker: broker ?? null,
    owner: owner ?? null,
  };
}

export interface PersonLead {
  id: string;
  status: InquiryStatus;
  channel: string;
  message: string | null;
  preferredDate: string | null;
  boatName: string | null;
  createdAt: Date;
}

/** A customer's leads, newest first. */
export async function listCustomerLeads(
  q: Queryable,
  customerId: string,
  limit = 50
): Promise<PersonLead[]> {
  return q
    .select({
      id: inquiries.id,
      status: inquiries.status,
      channel: inquiries.channel,
      message: inquiries.message,
      preferredDate: inquiries.preferredDate,
      boatName: boats.name,
      createdAt: inquiries.createdAt,
    })
    .from(inquiries)
    .leftJoin(boats, eq(boats.id, inquiries.boatId))
    .where(eq(inquiries.customerId, customerId))
    .orderBy(desc(inquiries.createdAt), asc(inquiries.id))
    .limit(limit);
}

export interface CrewWorkRow {
  tripId: string;
  tripNumber: number;
  stage: TripStage;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  as: "captain" | "crew";
}

/** The trips a captain or crew member is on between two moments, soonest first. */
export async function listCrewWork(
  q: Queryable,
  userId: string,
  from: Date,
  to: Date
): Promise<CrewWorkRow[]> {
  const { rows } = await q.execute<{
    trip_id: string;
    number: number;
    stage: TripStage;
    boat_name: string;
    starts_at: Date | string;
    ends_at: Date | string;
    timezone: string;
    as_role: "captain" | "crew";
  }>(sql`
    SELECT t.id AS trip_id, t.number, t.stage, coalesce(b.display_title, b.name) AS boat_name,
      tb.starts_at, tb.ends_at,
      coalesce((SELECT r.timezone FROM region r WHERE r.id = b.region_id),
               (SELECT r.timezone FROM region r WHERE r.id = t.region_id), 'America/New_York') AS timezone,
      CASE WHEN tb.captain_user_id = ${userId} THEN 'captain' ELSE 'crew' END AS as_role
    FROM trip_boat tb
    JOIN trip t ON t.id = tb.trip_id
    JOIN boat b ON b.id = tb.boat_id
    WHERE tb.removed_at IS NULL AND NOT t.hidden_until_paid
      AND t.stage IN ('QUOTED', 'RESERVED', 'CONFIRMED', 'COMPLETED')
      AND tb.starts_at >= ${from} AND tb.starts_at < ${to}
      AND (tb.captain_user_id = ${userId}
        OR EXISTS (SELECT 1 FROM trip_boat_crew c WHERE c.trip_boat_id = tb.id AND c.user_id = ${userId}))
    ORDER BY tb.starts_at, t.number
    LIMIT 50`);
  return rows.map((r) => ({
    tripId: r.trip_id,
    tripNumber: Number(r.number),
    stage: r.stage,
    boatName: r.boat_name,
    startsAt: toDate(r.starts_at) as Date,
    endsAt: toDate(r.ends_at) as Date,
    timezone: r.timezone,
    as: r.as_role,
  }));
}

/** A captain's profile as their person page shows it (Captain details), when they have one. */
export interface CaptainDetailsRow {
  status: CaptainStatus;
  licenseType: string | null;
  licenseNumber: string | null;
  licenseExpiry: Date | null;
  uscg: boolean;
  maxPassengers: number | null;
  defaultTripCostCents: number | null;
  adminNotes: string | null;
}

export async function getCaptainDetails(
  q: Queryable,
  userId: string
): Promise<CaptainDetailsRow | null> {
  const [row] = await q
    .select({
      status: captainProfiles.status,
      licenseType: captainProfiles.licenseType,
      licenseNumber: captainProfiles.licenseNumber,
      licenseExpiry: captainProfiles.licenseExpiry,
      uscg: captainProfiles.uscgLicensed,
      maxPassengers: captainProfiles.maxPassengers,
      defaultTripCostCents: captainProfiles.defaultTripCostCents,
      adminNotes: captainProfiles.adminNotes,
    })
    .from(captainProfiles)
    .where(eq(captainProfiles.userId, userId));
  return row ?? null;
}

/** A crew member's staff notes (crew_profile.admin_notes), when they have a crew profile. */
export async function getCrewNotes(
  q: Queryable,
  userId: string
): Promise<{ adminNotes: string | null } | null> {
  const [row] = await q
    .select({ adminNotes: crewProfiles.adminNotes })
    .from(crewProfiles)
    .where(eq(crewProfiles.userId, userId));
  return row ?? null;
}

/** Commissions owed now and paid since `yearStart`, for one broker. */
export async function brokerCommissionTotals(
  q: Queryable,
  brokerId: string,
  yearStart: Date
): Promise<{ owedCents: number; paidThisYearCents: number }> {
  const map = await brokerNumbers(q, [brokerId], yearStart);
  const n = map.get(brokerId);
  return { owedCents: n?.owedCents ?? 0, paidThisYearCents: n?.paidThisYearCents ?? 0 };
}

export interface OwnerWaitingRow {
  tripId: string;
  tripNumber: number;
  tripBoatId: string;
  stage: TripStage;
  /** The boat is KOS fleet's (the owner is KOS's own record). */
  isHouse: boolean;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  guestCount: number;
  occasion: string | null;
  ownerApproval: OwnerApproval;
  askedAt: Date | null;
  dueAt: Date | null;
  declinedAt: Date | null;
  declineReason: OwnerDeclineReason | null;
  dateTakenAt: Date | null;
}

/**
 * Waiting on an owner (PORTALS 9.7): their boats on upcoming open trips
 * that don't have the owner's OK yet, soonest first, with where the answer
 * stands. The door keeps the ones the owner still owes an answer on
 * (ownerJob), so a KOS fleet boat is listed only once its booked trip is in
 * the window.
 */
export async function listOwnerWaiting(
  q: Queryable,
  ownerAccountId: string,
  now: Date
): Promise<OwnerWaitingRow[]> {
  const rows = await q
    .select({
      tripId: trips.id,
      tripNumber: trips.number,
      tripBoatId: tripBoats.id,
      stage: trips.stage,
      isHouse: ownerAccounts.isHouse,
      boatName: sql<string>`coalesce(${boats.displayTitle}, ${boats.name})`,
      startsAt: tripBoats.startsAt,
      endsAt: tripBoats.endsAt,
      timezone: sql<string>`coalesce(
        (select r.timezone from region r where r.id = ${boats.regionId}),
        (select r.timezone from region r where r.id = ${trips.regionId}),
        'America/New_York')`,
      guestCount: tripBoats.guestCount,
      occasion: trips.occasion,
      ownerApproval: boats.ownerApproval,
      askedAt: tripBoats.ownerAskedAt,
      dueAt: tripBoats.ownerAnswerDueAt,
      declinedAt: tripBoats.ownerDeclinedAt,
      declineReason: tripBoats.ownerDeclineReason,
      dateTakenAt: ownerDateTakenAtSql,
    })
    .from(tripBoats)
    .innerJoin(trips, eq(trips.id, tripBoats.tripId))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .where(
      and(
        eq(tripBoats.ownerAccountId, ownerAccountId),
        isNull(tripBoats.removedAt),
        isNull(tripBoats.ownerConfirmedAt),
        inArray(trips.stage, [...OPEN_STAGES]),
        eq(trips.hiddenUntilPaid, false),
        gte(tripBoats.startsAt, now)
      )
    )
    .orderBy(asc(tripBoats.startsAt), asc(trips.number))
    .limit(50);
  return rows;
}
