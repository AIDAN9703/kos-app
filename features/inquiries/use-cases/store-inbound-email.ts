import type { UseCase } from "@/shared/lib/use-case";
import { getInboundEmailByMessageId } from "../queries/inbound-emails.reads";
import * as inboundWrites from "../queries/inbound-emails.writes";

export interface StoreInboundEmailInput {
  messageId: string;
  fromAddress: string;
  toAddress: string | null;
  subject: string | null;
  rawHtml: string | null;
  rawText: string | null;
}

/**
 * Stores a received email before anything parses it (the inbound-email door,
 * W3-7), deduped on its Message-ID. Then, when `needsIngest`, the door calls
 * ingestMarketplaceEmailFlow(inboundEmailId).
 *
 * A redelivery (`created: false`) returns the stored row. It still needs
 * ingesting when it has no inquiry and its last ingest failed or never
 * finished (FAILED, or PENDING after a timeout), so Resend's redelivery is the
 * retry and a lead is never dropped. An ingest already running at the same
 * moment is harmless: the email row lock makes one inquiry.
 */
export const storeInboundEmail: UseCase<
  StoreInboundEmailInput,
  { inboundEmailId: string; created: boolean; needsIngest: boolean }
> = async (ctx, input) => {
  const stored = await inboundWrites.insertInboundEmail(ctx.tx, { ...input, receivedAt: ctx.now });
  if (stored) return { inboundEmailId: stored.id, created: true, needsIngest: true };

  const existing = await getInboundEmailByMessageId(ctx.tx, input.messageId);
  if (!existing) {
    throw new Error(`Inbound email ${input.messageId} conflicted but isn't stored.`);
  }
  return {
    inboundEmailId: existing.id,
    created: false,
    needsIngest:
      existing.inquiryId === null &&
      (existing.parseStatus === "PENDING" || existing.parseStatus === "FAILED"),
  };
};
