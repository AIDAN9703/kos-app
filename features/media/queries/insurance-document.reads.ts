import { eq } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { boats } from "@/database/schema";

/** The boat's stored insurance document URL (a private file), or null. Not access-checked. */
export async function boatInsuranceDocument(q: Queryable, boatId: string): Promise<string | null> {
  const [row] = await q
    .select({ url: boats.insuranceDocumentUrl })
    .from(boats)
    .where(eq(boats.id, boatId))
    .limit(1);
  return row?.url ?? null;
}
