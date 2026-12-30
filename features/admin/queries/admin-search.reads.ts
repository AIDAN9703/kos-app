import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type AnyColumn,
  type SQL,
} from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatMakes,
  boatModels,
  boats,
  brokers,
  customers,
  ownerAccounts,
  payments,
  tripFigures,
  trips,
  users,
} from "@/database/schema";
import { listOnlySql } from "@/features/customers/queries/list-only.reads";
import { likePattern } from "@/features/trips/queries/trip-sql";
import type { PaymentState, TripStage } from "@/shared/domain/values";

/**
 * What the command bar's search reads that the trips and inquiries modules
 * don't: people across customers, logins and brokers; owners; boats; and the
 * trips an amount could belong to. The door (admin-search.data.ts) ranks
 * them (admin-search.rank.ts).
 */

/** Phone digits in a column, compared with the digits typed. */
function phoneDigitsLike(column: AnyColumn, digits: string): SQL {
  return sql`regexp_replace(coalesce(${column}, ''), '\\D', '', 'g') like ${`%${digits}%`}`;
}

/** The digits of a query, when there are enough of them to be part of a phone number. */
function phoneDigits(text: string): string | null {
  const digits = text.replace(/\D/g, "");
  return digits.length >= 4 ? digits : null;
}

export interface PersonSearchRow {
  customerId: string | null;
  userId: string | null;
  brokerId: string | null;
  name: string;
  email: string | null;
  phone: string | null;
  /** The login's roles ("admin,broker"), when they have one. */
  roles: string | null;
  /** Only an address on the mailing list so far (listOnlySql): the caller ranks them last. */
  listOnly: boolean;
}

/** A login's shown name: its name, else first and last, else the email. */
const userName = sql<string>`coalesce(nullif(btrim(${users.name}), ''), nullif(btrim(concat_ws(' ', ${users.firstName}, ${users.lastName})), ''), ${users.email})`;

/**
 * People whose name, email or phone matches, from all three places a person
 * lives: customers (with the login and broker record they're linked to),
 * logins (with their customer), and brokers (with their login and customer).
 * Each list is cut at `limit`. Someone who is only on the mailing list comes
 * after the guests, so an imported list never pushes a guest out. The caller
 * merges the lists into one row per person (mergePeople), customers first.
 * `from` says which the viewer reads: the guests (customer records), the
 * people with a login (logins and brokers), or both (the door's per-kind
 * search).
 */
export async function searchPeople(
  q: Queryable,
  text: string,
  limit: number,
  from: { guests: boolean; logins: boolean } = { guests: true, logins: true }
): Promise<PersonSearchRow[]> {
  const pattern = likePattern(text);
  const digits = phoneDigits(text);
  // Named, so the order reads the column rather than working it out again.
  const listOnly = listOnlySql().as("list_only");

  const fromCustomers = !from.guests
    ? []
    : await q
        .select({
          customerId: customers.id,
          userId: customers.userId,
          brokerId: brokers.id,
          name: customers.name,
          email: customers.email,
          phone: customers.phone,
          roles: users.role,
          listOnly,
        })
        .from(customers)
        .leftJoin(users, eq(users.id, customers.userId))
        .leftJoin(brokers, eq(brokers.userId, customers.userId))
        .where(
          or(
            ilike(customers.name, pattern),
            ilike(customers.email, pattern),
            ilike(customers.company, pattern),
            digits ? phoneDigitsLike(customers.phone, digits) : undefined
          )
        )
        .orderBy(listOnly, desc(customers.updatedAt), desc(customers.id))
        .limit(limit);

  if (!from.logins) return fromCustomers;

  const fromUsers = await q
    .select({
      customerId: customers.id,
      userId: users.id,
      brokerId: brokers.id,
      name: userName,
      email: users.email,
      phone: users.phoneNumber,
      roles: users.role,
    })
    .from(users)
    .leftJoin(customers, eq(customers.userId, users.id))
    .leftJoin(brokers, eq(brokers.userId, users.id))
    .where(
      or(
        ilike(users.name, pattern),
        ilike(users.firstName, pattern),
        ilike(users.lastName, pattern),
        ilike(users.email, pattern),
        digits ? phoneDigitsLike(users.phoneNumber, digits) : undefined
      )
    )
    .orderBy(desc(users.updatedAt), desc(users.id))
    .limit(limit);

  const fromBrokers = await q
    .select({
      customerId: customers.id,
      userId: brokers.userId,
      brokerId: brokers.id,
      name: brokers.name,
      email: brokers.email,
      phone: brokers.phone,
      roles: users.role,
    })
    .from(brokers)
    .leftJoin(users, eq(users.id, brokers.userId))
    .leftJoin(customers, eq(customers.userId, brokers.userId))
    .where(
      or(
        ilike(brokers.name, pattern),
        ilike(brokers.email, pattern),
        digits ? phoneDigitsLike(brokers.phone, digits) : undefined
      )
    )
    .orderBy(desc(brokers.updatedAt), desc(brokers.id))
    .limit(limit);

  // Someone with a login is never only on the mailing list, nor is a broker.
  const known = [...fromUsers, ...fromBrokers].map((row) => ({ ...row, listOnly: false }));
  return [...fromCustomers, ...known];
}

export interface OwnerSearchRow {
  id: string;
  name: string;
  isHouse: boolean;
  contactEmail: string | null;
  boatCount: number;
}

/** Owner records whose name, contact email or phone matches, with how many boats they hold. */
export async function searchOwners(
  q: Queryable,
  text: string,
  limit: number
): Promise<OwnerSearchRow[]> {
  const pattern = likePattern(text);
  const digits = phoneDigits(text);
  return q
    .select({
      id: ownerAccounts.id,
      name: ownerAccounts.name,
      isHouse: ownerAccounts.isHouse,
      contactEmail: ownerAccounts.contactEmail,
      boatCount: count(boats.id),
    })
    .from(ownerAccounts)
    .leftJoin(boats, eq(boats.ownerAccountId, ownerAccounts.id))
    .where(
      or(
        ilike(ownerAccounts.name, pattern),
        ilike(ownerAccounts.contactEmail, pattern),
        digits ? phoneDigitsLike(ownerAccounts.contactPhone, digits) : undefined
      )
    )
    .groupBy(
      ownerAccounts.id,
      ownerAccounts.name,
      ownerAccounts.isHouse,
      ownerAccounts.contactEmail
    )
    .orderBy(desc(ownerAccounts.isHouse), ownerAccounts.name)
    .limit(limit);
}

export interface BoatSearchRow {
  id: string;
  name: string;
  active: boolean;
  locationLabel: string | null;
  ownerName: string;
  ownerIsHouse: boolean;
}

/** Boats whose name, listing title, make, model or place matches. */
export async function searchBoats(
  q: Queryable,
  text: string,
  limit: number
): Promise<BoatSearchRow[]> {
  const pattern = likePattern(text);
  return q
    .select({
      id: boats.id,
      name: boats.name,
      active: boats.active,
      locationLabel: boats.locationLabel,
      ownerName: ownerAccounts.name,
      ownerIsHouse: ownerAccounts.isHouse,
    })
    .from(boats)
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, boats.ownerAccountId))
    .where(
      or(
        ilike(boats.name, pattern),
        ilike(boats.displayTitle, pattern),
        ilike(boats.locationLabel, pattern),
        sql`${boats.makeId} in (select ${boatMakes.id} from ${boatMakes} where ${boatMakes.name} ilike ${pattern})`,
        sql`${boats.modelId} in (select ${boatModels.id} from ${boatModels} where ${boatModels.name} ilike ${pattern})`
      )
    )
    .orderBy(desc(boats.active), boats.name)
    .limit(limit);
}

/** Trips that can still owe money: an amount typed into search is checked against these. */
const OWING_STAGES: TripStage[] = ["REQUESTED", "QUOTED", "RESERVED", "CONFIRMED", "COMPLETED"];

export interface TripAmountRow {
  tripId: string;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  /** Bank payments on their way in. */
  clearingCents: number;
  depositCents: number;
}

/**
 * The visible trips that can still owe whose balance, deposit or total is
 * this amount, as trip_figures keeps them, most recently changed first.
 * tripAmountMatch says which one each is, and whether a bank payment on its
 * way covers a balance (clearingCents).
 */
export async function tripsOfAmount(q: Queryable, cents: number): Promise<TripAmountRow[]> {
  return q
    .select({
      tripId: trips.id,
      totalCents: tripFigures.totalCents,
      paidCents: tripFigures.paidCents,
      balanceCents: tripFigures.balanceCents,
      clearingCents: tripFigures.clearingCents,
      depositCents: tripFigures.depositCents,
    })
    .from(tripFigures)
    .innerJoin(trips, eq(trips.id, tripFigures.tripId))
    .where(
      and(
        eq(trips.hiddenUntilPaid, false),
        inArray(trips.stage, OWING_STAGES),
        or(
          eq(tripFigures.balanceCents, cents),
          eq(tripFigures.depositCents, cents),
          eq(tripFigures.totalCents, cents)
        )
      )
    )
    .orderBy(desc(trips.updatedAt), desc(trips.id));
}

/** Money that has landed or is landing: what a matching bank deposit would be. */
const LANDED: PaymentState[] = ["SUCCEEDED", "PROCESSING"];

export interface PaymentAmountRow {
  tripId: string;
  /** SUCCEEDED, or PROCESSING while a bank payment clears. */
  state: PaymentState;
  receivedAt: Date | null;
  createdAt: Date;
}

/** Payments of exactly this amount on visible trips, newest first. */
export async function paymentsOfAmount(
  q: Queryable,
  cents: number,
  limit: number
): Promise<PaymentAmountRow[]> {
  return q
    .select({
      tripId: payments.tripId,
      state: payments.state,
      receivedAt: payments.receivedAt,
      createdAt: payments.createdAt,
    })
    .from(payments)
    .innerJoin(trips, eq(trips.id, payments.tripId))
    .where(
      and(
        eq(payments.amountCents, cents),
        inArray(payments.state, LANDED),
        eq(trips.hiddenUntilPaid, false)
      )
    )
    .orderBy(desc(payments.createdAt), desc(payments.id))
    .limit(limit);
}
