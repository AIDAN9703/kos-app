import { db } from "@/database/client";
import { systemActor } from "@/shared/lib/auth/actor";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { emailBodyText, parseMarketplaceEmail } from "../marketplace-email";
import { getInboundEmail } from "../queries/inbound-emails.reads";
import * as inboundWrites from "../queries/inbound-emails.writes";
import { recordMarketplaceLead } from "./record-marketplace-lead";

const ACTOR = systemActor("inbound-email");

/**
 * Turns a stored marketplace email into an inquiry (rule 5.1). The parse, which
 * may call the LLM, runs outside any transaction; then one transaction makes
 * the inquiry and records the parse status. Safe to run again: an email that
 * already became an inquiry returns it, and a failure leaves the email stored
 * (status FAILED, with the error) to be ingested again when Resend redelivers
 * it (storeInboundEmail's needsIngest). Never drops a lead: a failed parse
 * still makes a needs-review inquiry.
 */
export async function ingestMarketplaceEmailFlow(
  inboundEmailId: string
): Promise<{ inquiryId: string | null; method: string }> {
  const email = await getInboundEmail(db, inboundEmailId);
  if (!email) return { inquiryId: null, method: "NOT_FOUND" };
  if (email.inquiryId) return { inquiryId: email.inquiryId, method: email.parseStatus };

  try {
    const parsed = await parseMarketplaceEmail({
      from: email.fromAddress,
      subject: email.subject,
      html: email.rawHtml,
      text: email.rawText,
    });
    if (parsed.method === "IGNORED" || !parsed.lead) {
      await inTransaction((tx) =>
        inboundWrites.setInboundEmailOutcome(tx, email.id, { parseStatus: "IGNORED" })
      );
      return { inquiryId: null, method: "IGNORED" };
    }
    const { inquiryId } = await runUseCase(
      recordMarketplaceLead,
      {
        inboundEmailId: email.id,
        lead: parsed.lead,
        method: parsed.method,
        bodyText: emailBodyText({ html: email.rawHtml, text: email.rawText }),
      },
      ACTOR
    );
    return { inquiryId, method: parsed.method };
  } catch (error) {
    console.error(`[inbound-email] Ingesting ${email.id} failed:`, error);
    await inTransaction((tx) =>
      inboundWrites.setInboundEmailOutcome(tx, email.id, {
        parseStatus: "FAILED",
        error: error instanceof Error ? error.message : "Unknown error",
      })
    ).catch((e) =>
      console.error(`[inbound-email] Recording the failure of ${email.id} failed:`, e)
    );
    return { inquiryId: null, method: "FAILED" };
  }
}
