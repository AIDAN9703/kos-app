import { and, eq, notInArray, sql } from "drizzle-orm";
import type { Queryable, Tx } from "@/database/client";
import { offerGuests, offers } from "@/database/schema";
import { AccessDenied, InvalidFields, isUniqueViolation } from "@/shared/lib/errors";
import { cleanOfferCode, OFFER_CODE } from "../domain/offer-rules";
import type { OfferRow } from "../offer.types";

/**
 * Offer writes. Only offers writes marketing.offer and marketing.offer_guest. trip.offer_id is the
 * trips feature's column (updateTrip), and the code's line is trip-lines.writes'.
 *
 * Both locks are on the offer's one row, so a claim and an edit wait for each other. A lock comes
 * back with the row as the one before it left it, but a count in the same statement would be from
 * before the wait: count in the next one.
 *
 * They are FOR NO KEY UPDATE, not FOR UPDATE, because writing a trip's code line makes Postgres
 * check its offer_id with a KEY SHARE lock on this row. FOR UPDATE would make that check wait. A
 * staff edit that adds or moves a boat holds the boat's dates by then, and a guest who is claiming
 * the code may be waiting for those same dates: a deadlock.
 */

/** SELECT … FOR NO KEY UPDATE by the code as typed. Null when no offer has it (any more). */
export async function lockOfferByCode(tx: Tx, typed: string): Promise<OfferRow | null> {
  const code = cleanOfferCode(typed);
  if (!OFFER_CODE.test(code)) return null;
  const [row] = await tx.select().from(offers).where(eq(offers.code, code)).for("no key update");
  return row ?? null;
}

/** SELECT … FOR NO KEY UPDATE by id. AccessDenied (404) when it isn't there. */
export async function lockOffer(tx: Tx, id: string): Promise<OfferRow> {
  const [row] = await tx.select().from(offers).where(eq(offers.id, id)).for("no key update");
  if (!row) throw new AccessDenied("That offer doesn't exist.", 404);
  return row;
}

/** The unique code, said under the form's own field. */
function codeTaken(error: unknown, code: string | undefined): unknown {
  if (!isUniqueViolation(error, "offer_code_unique")) return error;
  const message = `Another offer already uses ${code}.`;
  return new InvalidFields({ code: [message] }, message);
}

/** A new offer. InvalidFields when another one has its code. */
export async function insertOffer(tx: Tx, row: typeof offers.$inferInsert): Promise<string> {
  try {
    const [created] = await tx.insert(offers).values(row).returning({ id: offers.id });
    return created.id;
  } catch (error) {
    throw codeTaken(error, row.code);
  }
}

/** Changes an offer the caller has locked, and stamps updated_at. */
export async function updateOffer(
  tx: Tx,
  id: string,
  patch: Partial<typeof offers.$inferInsert>
): Promise<void> {
  try {
    await tx
      .update(offers)
      .set({ updatedAt: sql`now()`, ...patch })
      .where(eq(offers.id, id));
  } catch (error) {
    throw codeTaken(error, patch.code);
  }
}

/** Deletes an offer the caller has locked, and its picked guests with it (ON DELETE CASCADE). */
export async function deleteOffer(tx: Tx, id: string): Promise<void> {
  await tx.delete(offers).where(eq(offers.id, id));
}

/** Makes these the offer's picked guests, and says who was added and taken off. The caller holds the offer. */
export async function setOfferGuests(
  tx: Tx,
  offerId: string,
  customerIds: readonly string[]
): Promise<{ added: string[]; removed: string[] }> {
  const gone = await tx
    .delete(offerGuests)
    .where(
      and(
        eq(offerGuests.offerId, offerId),
        customerIds.length === 0 ? undefined : notInArray(offerGuests.customerId, [...customerIds])
      )
    )
    .returning({ customerId: offerGuests.customerId });
  const added =
    customerIds.length === 0
      ? []
      : await tx
          .insert(offerGuests)
          .values(customerIds.map((customerId) => ({ offerId, customerId })))
          .onConflictDoNothing()
          .returning({ customerId: offerGuests.customerId });
  return { added: added.map((r) => r.customerId), removed: gone.map((r) => r.customerId) };
}

/**
 * Every offer the first is picked for, the second is too: for when two records of one person are
 * joined, before the first is deleted and takes its picks with it.
 */
export async function moveOfferPicks(
  q: Queryable,
  fromCustomerId: string,
  toCustomerId: string
): Promise<void> {
  await q.execute(sql`
    insert into marketing.offer_guest (offer_id, customer_id)
    select offer_id, ${toCustomerId}::uuid
    from marketing.offer_guest
    where customer_id = ${fromCustomerId}::uuid
    on conflict do nothing`);
}
