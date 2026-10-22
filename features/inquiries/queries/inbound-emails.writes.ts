import { eq } from "drizzle-orm";
import type { Tx } from "@/database/client";
import { inboundEmails } from "@/database/schema";
import { AccessDenied } from "@/shared/lib/errors";
import type { InboundEmailParseStatus, InboundEmailRow } from "./inbound-emails.reads";

/**
 * The inbound email rows (Resend inbound webhook). Every email is stored before
 * it is parsed, deduped on its Message-ID, so nothing is dropped and a stored
 * email can be parsed again.
 */

/** Stores an email once. Null when that Message-ID was already stored (a redelivery). */
export async function insertInboundEmail(
  tx: Tx,
  row: {
    messageId: string;
    fromAddress: string;
    toAddress: string | null;
    subject: string | null;
    rawHtml: string | null;
    rawText: string | null;
    receivedAt: Date;
  }
): Promise<{ id: string } | null> {
  const [stored] = await tx
    .insert(inboundEmails)
    .values(row)
    .onConflictDoNothing({ target: inboundEmails.messageId })
    .returning({ id: inboundEmails.id });
  return stored ?? null;
}

/** SELECT … FOR UPDATE, so two ingests of one email can't both make an inquiry. */
export async function lockInboundEmail(tx: Tx, id: string): Promise<InboundEmailRow> {
  const [row] = await tx.select().from(inboundEmails).where(eq(inboundEmails.id, id)).for("update");
  if (!row) throw new AccessDenied("That email isn't stored.", 404);
  return row;
}

/** What became of a stored email: ignored, parsed (and how), or failed with the error. */
export async function setInboundEmailOutcome(
  tx: Tx,
  id: string,
  outcome: { parseStatus: InboundEmailParseStatus; error?: string | null }
): Promise<void> {
  await tx
    .update(inboundEmails)
    .set({ parseStatus: outcome.parseStatus, error: outcome.error ?? null })
    .where(eq(inboundEmails.id, id));
}
