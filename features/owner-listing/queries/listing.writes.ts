import { and, eq, inArray, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { boats } from "@/database/schema";

/**
 * The listing flow's writes that run inside a use case. The flow's other
 * boat fields are saved by listing.service.ts (the kept CRUD style).
 */

/** Who captains the boat and whether fuel is in the price: the trips step's answers. */
export async function setTripTerms(
  tx: Tx,
  boatId: string,
  terms: { captainArrangement: string; fuelIncluded: boolean }
): Promise<void> {
  await tx
    .update(boats)
    .set({
      captainArrangement: terms.captainArrangement,
      fuelIncluded: terms.fuelIncluded,
      updatedAt: sql`now()`,
    })
    .where(eq(boats.id, boatId));
}

/**
 * A self-listed boat's draft goes to the KOS team. False when it isn't a
 * draft (or a listing sent back for changes) any more.
 */
export async function markListingSubmitted(tx: Tx, boatId: string, at: Date): Promise<boolean> {
  const updated = await tx
    .update(boats)
    .set({ listingStatus: "IN_REVIEW", listingSubmittedAt: at, updatedAt: sql`now()` })
    .where(
      and(
        eq(boats.id, boatId),
        eq(boats.managedBy, "OWNER"),
        inArray(boats.listingStatus, ["DRAFT", "CHANGES_REQUESTED"])
      )
    )
    .returning({ id: boats.id });
  return updated.length > 0;
}
