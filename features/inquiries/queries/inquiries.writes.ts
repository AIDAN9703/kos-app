import { and, eq, isNull, sql } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { inboundEmails, inquiries } from "@/database/schema";
import { AccessDenied } from "@/shared/lib/errors";
import type { InquiryRow } from "../inquiry.types";
import { getInquiry } from "./inquiries.reads";

/** Inquiry writes. Only the inquiries feature writes `inquiry` and `inbound_email.inquiry_id` (1.4). */

export async function insertInquiry(
  tx: Tx,
  row: typeof inquiries.$inferInsert
): Promise<{ id: string }> {
  const [created] = await tx.insert(inquiries).values(row).returning({ id: inquiries.id });
  return created;
}

/** SELECT … FOR UPDATE on the inquiry row, then the full row. AccessDenied (404) when it's gone. */
export async function lockInquiry(tx: Tx, id: string): Promise<InquiryRow> {
  const [locked] = await tx
    .select({ id: inquiries.id })
    .from(inquiries)
    .where(eq(inquiries.id, id))
    .for("update");
  const row = locked ? await getInquiry(tx, id) : null;
  if (!row) throw new AccessDenied("That inquiry doesn't exist.", 404);
  return row;
}

/** Updates an inquiry and stamps updated_at (a patch may carry its own). */
export async function updateInquiry(
  tx: Tx,
  id: string,
  patch: Partial<typeof inquiries.$inferInsert>
): Promise<void> {
  await tx
    .update(inquiries)
    .set({ updatedAt: sql`now()`, ...patch })
    .where(eq(inquiries.id, id));
}

/** UPDATE … WHERE staff_user_id IS NULL. False when someone claimed it first. */
export async function claimInquiryRow(tx: Tx, id: string, userId: string): Promise<boolean> {
  const rows = await tx
    .update(inquiries)
    .set({ staffUserId: userId, updatedAt: sql`now()` })
    .where(and(eq(inquiries.id, id), isNull(inquiries.staffUserId)))
    .returning({ id: inquiries.id });
  return rows.length === 1;
}

/** Records which inquiry a stored marketplace email became. */
export async function linkInboundEmail(
  tx: Tx,
  inboundEmailId: string,
  inquiryId: string
): Promise<void> {
  await tx.update(inboundEmails).set({ inquiryId }).where(eq(inboundEmails.id, inboundEmailId));
}
