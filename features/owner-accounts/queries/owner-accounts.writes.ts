import type { Tx } from "@/database/client";
import { ownerAccounts } from "@/database/schema";

/** A new owner account (never the house one). Returns its id. */
export async function insertOwnerAccount(
  tx: Tx,
  v: {
    name: string;
    kind: "INDIVIDUAL" | "BUSINESS";
    contactEmail: string | null;
    contactPhone: string | null;
    at: Date;
  }
): Promise<string> {
  const [row] = await tx
    .insert(ownerAccounts)
    .values({
      name: v.name,
      kind: v.kind,
      contactEmail: v.contactEmail,
      contactPhone: v.contactPhone,
      createdAt: v.at,
      updatedAt: v.at,
    })
    .returning({ id: ownerAccounts.id });
  return row.id;
}
