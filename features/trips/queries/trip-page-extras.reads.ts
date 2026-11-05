import { and, asc, eq, inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import {
  boatMakes,
  boatModels,
  boats,
  brokers,
  ownerAccounts,
  ownerPayouts,
  tripBoats,
} from "@/database/schema";
import type { OwnerApproval, PayoutStatus } from "@/shared/domain/values";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { ownerDateTakenAtSql } from "./trip-sql";

/**
 * What the trip page shows beyond getTripPageData (PORTALS 9.3, 8.1): each
 * boat's make and model ("Azimut 55"), its owner's phone and how they're
 * paid (the owner line, Owner gets), the owner payouts made on it (paid
 * Nov 9), and the broker who brought the trip with their rate (Brought by).
 */
export interface TripPageExtras {
  /** By trip boat id. */
  boats: Map<
    string,
    {
      ownerAccountId: string;
      ownerPhone: string | null;
      payoutMethod: "STRIPE" | "ZELLE" | null;
      /** "Azimut 55", or null when the boat has no make on file. */
      model: string | null;
      /** Ask or Pre-approved (PORTALS 7.1), as the boat is set now. */
      ownerApproval: OwnerApproval;
      /** A late yes that found the date taken (trip.owner_date_taken), or null. */
      dateTakenAt: Date | null;
      payouts: { amountCents: number; reversedCents: number; status: PayoutStatus; paidAt: Date | null }[];
    }
  >;
  broker: {
    id: string;
    name: string;
    userId: string | null;
    isTeam: boolean;
    defaultCommissionBps: number | null;
  } | null;
}

export async function getTripPageExtras(
  q: Queryable,
  tripId: string,
  broughtByBrokerId: string | null
): Promise<TripPageExtras> {
  const out: TripPageExtras = { boats: new Map(), broker: null };
  if (!isUuid(tripId)) return out;
  const rows = await q
    .select({
      tripBoatId: tripBoats.id,
      ownerAccountId: tripBoats.ownerAccountId,
      ownerPhone: ownerAccounts.contactPhone,
      payoutMethod: ownerAccounts.payoutMethod,
      make: boatMakes.name,
      model: boatModels.name,
      ownerApproval: boats.ownerApproval,
      dateTakenAt: ownerDateTakenAtSql,
    })
    .from(tripBoats)
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .leftJoin(boatMakes, eq(boatMakes.id, boats.makeId))
    .leftJoin(boatModels, and(eq(boatModels.id, boats.modelId), eq(boatModels.makeId, boats.makeId)))
    .where(eq(tripBoats.tripId, tripId));
  const ids = rows.map((r) => r.tripBoatId);
  const payouts =
    ids.length === 0
      ? []
      : await q
          .select({
            tripBoatId: ownerPayouts.tripBoatId,
            amountCents: ownerPayouts.amountCents,
            reversedCents: ownerPayouts.reversedCents,
            status: ownerPayouts.status,
            paidAt: ownerPayouts.paidAt,
          })
          .from(ownerPayouts)
          .where(inArray(ownerPayouts.tripBoatId, ids))
          .orderBy(asc(ownerPayouts.createdAt), asc(ownerPayouts.id));
  for (const r of rows) {
    out.boats.set(r.tripBoatId, {
      ownerAccountId: r.ownerAccountId,
      ownerPhone: r.ownerPhone?.trim() || null,
      payoutMethod: r.payoutMethod ?? null,
      model: [r.make, r.model].filter(Boolean).join(" ") || null,
      ownerApproval: r.ownerApproval,
      dateTakenAt: r.dateTakenAt,
      payouts: payouts
        .filter((p) => p.tripBoatId === r.tripBoatId)
        .map(({ tripBoatId: _t, ...p }) => p),
    });
  }

  if (broughtByBrokerId && isUuid(broughtByBrokerId)) {
    const [broker] = await q
      .select({
        id: brokers.id,
        name: brokers.name,
        userId: brokers.userId,
        isTeam: brokers.isTeam,
        defaultCommissionBps: brokers.defaultCommissionBps,
      })
      .from(brokers)
      .where(eq(brokers.id, broughtByBrokerId))
      .limit(1);
    out.broker = broker ?? null;
  }
  return out;
}
