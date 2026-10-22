import { eq } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { inboundEmails } from "@/database/schema";

/** A stored marketplace notification email (Resend inbound), as the ingest flow reads it. */
export type InboundEmailRow = typeof inboundEmails.$inferSelect;
export type InboundEmailParseStatus = InboundEmailRow["parseStatus"];

export async function getInboundEmail(q: Queryable, id: string): Promise<InboundEmailRow | null> {
  const [row] = await q.select().from(inboundEmails).where(eq(inboundEmails.id, id)).limit(1);
  return row ?? null;
}

/** The stored email with this Message-ID (a redelivery finds the first delivery's row). */
export async function getInboundEmailByMessageId(
  q: Queryable,
  messageId: string
): Promise<InboundEmailRow | null> {
  const [row] = await q
    .select()
    .from(inboundEmails)
    .where(eq(inboundEmails.messageId, messageId))
    .limit(1);
  return row ?? null;
}
