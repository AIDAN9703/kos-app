import { inArray } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { ownerAccounts } from "@/database/schema";
import { failedOwnerPayouts } from "@/features/owner-payouts/queries/payouts.reads";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { FailedPayoutFact, OwnerPayFact } from "../domain/money-groups";

/**
 * What Money's To pay needs beyond owner-payouts' payout lines: how each
 * owner is paid, and the payouts that failed. Not access-checked: the door
 * decides who may see it.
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
