import type { UseCase } from "@/shared/lib/use-case";
import type { ParsedMarketplaceLead } from "../marketplace-email";
import * as inboundWrites from "../queries/inbound-emails.writes";
import { submitInquiry } from "./submit-inquiry";

/** The excerpt staff see when an email couldn't be read automatically. */
const EXCERPT_CHARS = 1500;

/** The inquiry's message: the boat, the guest's words, the platform thread, and the excerpt on a failed parse. */
export function marketplaceLeadMessage(
  lead: ParsedMarketplaceLead,
  method: "PARSED" | "FALLBACK_LLM" | "FAILED",
  email: { subject: string | null; bodyText: string }
): string | null {
  const parts = [
    lead.boatName ? `Boat: ${lead.boatName}` : null,
    lead.message,
    lead.threadUrl ? `Marketplace thread: ${lead.threadUrl}` : null,
    method === "FAILED"
      ? `--- Could not parse automatically. Email excerpt ---\n${email.subject ?? ""}\n${email.bodyText.slice(0, EXCERPT_CHARS)}`
      : null,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join("\n\n") : null;
}

/**
 * Internal to ingestMarketplaceEmailFlow, not a door's to call: one parsed
 * marketplace email becomes one inquiry, in one transaction with its parse
 * status. The email row is locked first, so ingesting the same email twice
 * makes one inquiry.
 */
export const recordMarketplaceLead: UseCase<
  {
    inboundEmailId: string;
    lead: ParsedMarketplaceLead;
    method: "PARSED" | "FALLBACK_LLM" | "FAILED";
    bodyText: string;
  },
  { inquiryId: string; created: boolean }
> = async (ctx, input) => {
  const email = await inboundWrites.lockInboundEmail(ctx.tx, input.inboundEmailId);
  if (email.inquiryId) return { inquiryId: email.inquiryId, created: false };

  const { lead, method } = input;
  const label = lead.channel === "BOATSETTER" ? "Boatsetter" : "GetMyBoat";
  const { inquiryId } = await submitInquiry(ctx, {
    contact: {
      name: lead.name ?? `${label} lead (needs review)`,
      email: lead.email,
      relayEmail: lead.relayEmail,
      phone: lead.phone,
      source: "inquiry",
    },
    channel: lead.channel,
    message: marketplaceLeadMessage(lead, method, {
      subject: email.subject,
      bodyText: input.bodyText,
    }),
    preferredDate: lead.preferredDate,
    guestCount: lead.guestCount,
    inboundEmailId: email.id,
  });
  await inboundWrites.setInboundEmailOutcome(ctx.tx, email.id, { parseStatus: method });
  return { inquiryId, created: true };
};
