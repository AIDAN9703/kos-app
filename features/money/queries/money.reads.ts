import { and, asc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  ownerAccounts,
  payments,
  refunds,
  regions,
  tripBoats,
  trips,
} from "@/database/schema";
import { failedOwnerPayouts } from "@/features/owner-payouts/queries/payouts.reads";
import { tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { MANUAL_PAYMENT_METHODS, type PaymentMethod, type RegionId } from "@/shared/domain/values";
import type { FailedPayoutFact, OwnerPayFact, PendingRefundFact } from "../domain/money-groups";

/**
 * What Money needs beyond the reads other features own: how each owner is
 * paid, the payouts that failed, guests' hand refunds not sent yet, how to
 * reach a guest, boats' names and the active regions. Not access-checked:
 * the door decides who may see it.
 */

/** Each owner's name, Zelle and direct deposit bank, by owner account id. */
export async function ownerPayFacts(
  q: Queryable,
  ownerAccountIds: string[]
): Promise<Map<string, OwnerPayFact>> {
  const ids = [...new Set(ownerAccountIds)];
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({
      id: ownerAccounts.id,
      name: ownerAccounts.name,
      zelleContact: ownerAccounts.zelleContact,
      bankLast4: ownerAccounts.stripeBankLast4,
    })
    .from(ownerAccounts)
    .where(inArray(ownerAccounts.id, ids));
  return new Map(
    rows.map((r) => [r.id, { name: r.name, zelleContact: r.zelleContact, bankLast4: r.bankLast4 }])
  );
}

/**
 * Failed owner payouts as To pay's Problems show them: owner-payouts'
 * failedOwnerPayouts, the same read as Needs you's PAYOUT_FAILED rows.
 */
export async function failedPayoutFacts(q: Queryable, now: Date): Promise<FailedPayoutFact[]> {
  return (await failedOwnerPayouts(q, now)).map((r) => ({
    payoutId: r.payoutId,
    ownerAccountId: r.ownerAccountId,
    tripBoatId: r.tripBoatId,
    tripId: r.tripId,
    tripRef: formatTripRef(r.number),
    boatName: r.boatTitle || r.boatName,
    startsAt: r.startsAt,
    timezone: r.timezone,
    method: r.method,
    amountCents: r.amountCents,
    failureReason: r.failureReason,
    sentAt: r.sentAt,
  }));
}

const METHOD_WORDS: Partial<Record<PaymentMethod, string>> = {
  ZELLE: "Zelle",
  CASH: "cash",
  CHECK: "check",
  WIRE: "wire",
  MARKETPLACE: "the marketplace",
  OTHER: "hand",
};

/**
 * Guests' refunds paid back by hand that nobody has marked sent: PENDING
 * refunds of a Zelle, cash or check payment (no Stripe id), oldest first.
 */
export async function pendingHandRefunds(q: Queryable): Promise<PendingRefundFact[]> {
  const rows = await q
    .select({
      refundId: refunds.id,
      amountCents: refunds.amountCents,
      createdAt: refunds.createdAt,
      method: payments.method,
      tripId: trips.id,
      number: trips.number,
      guestName: customers.name,
      timezone: tripTimezoneSql,
    })
    .from(refunds)
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .innerJoin(trips, eq(trips.id, payments.tripId))
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(
      and(
        eq(refunds.status, "PENDING"),
        eq(refunds.kind, "REFUND"),
        isNull(refunds.stripeRefundId),
        inArray(payments.method, [...MANUAL_PAYMENT_METHODS])
      )
    )
    .orderBy(asc(refunds.createdAt));
  return rows.map((r) => ({
    refundId: r.refundId,
    tripId: r.tripId,
    tripRef: formatTripRef(r.number),
    guestName: r.guestName?.trim() || "Guest",
    method: (r.method && METHOD_WORDS[r.method]) || "hand",
    amountCents: r.amountCents,
    createdAt: r.createdAt,
    timezone: r.timezone,
  }));
}

/** How Send the balance link can reach each trip's guest: an email, and texts they agreed to. */
export async function guestReach(
  q: Queryable,
  tripIds: string[]
): Promise<Map<string, { email: boolean; sms: boolean }>> {
  const ids = [...new Set(tripIds)];
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({
      tripId: trips.id,
      email: customers.email,
      phone: customers.phone,
      smsConsentAt: customers.smsConsentAt,
      smsOptedOutAt: customers.smsOptedOutAt,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .where(inArray(trips.id, ids));
  return new Map(
    rows.map((r) => [
      r.tripId,
      {
        email: Boolean(r.email?.trim()),
        sms: Boolean(r.phone) && r.smsConsentAt !== null && r.smsOptedOutAt === null,
      },
    ])
  );
}

/** Each trip's boats' names (its listing title when it has one), the ones still on it first. */
export async function boatNamesByTrip(q: Queryable, tripIds: string[]): Promise<Map<string, string[]>> {
  const ids = [...new Set(tripIds)];
  if (ids.length === 0) return new Map();
  const rows = await q
    .select({ tripId: tripBoats.tripId, name: boats.name, title: boats.displayTitle, removedAt: tripBoats.removedAt })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .where(inArray(tripBoats.tripId, ids))
    .orderBy(asc(tripBoats.sortOrder), asc(tripBoats.startsAt));
  const on = new Map<string, string[]>();
  const off = new Map<string, string[]>();
  for (const r of rows) {
    const into = r.removedAt === null ? on : off;
    into.set(r.tripId, [...(into.get(r.tripId) ?? []), r.title?.trim() || r.name]);
  }
  return new Map(ids.map((id) => [id, [...new Set([...(on.get(id) ?? []), ...(off.get(id) ?? [])])]]));
}

/** The active regions, in their order. */
export async function activeRegions(q: Queryable): Promise<{ id: RegionId; name: string }[]> {
  const rows = await q
    .select({ id: regions.id, name: regions.name })
    .from(regions)
    .where(and(eq(regions.isActive, true), isNotNull(regions.name)))
    .orderBy(asc(regions.sortOrder), asc(regions.id));
  return rows.map((r) => ({ id: r.id as RegionId, name: r.name }));
}
