import { logEvent } from "@/features/history/log";
import { adminAssignee } from "@/features/pipeline/use-cases/assignee";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { ParsedMarketplaceLead } from "../marketplace-email";
import * as inboundWrites from "../queries/inbound-emails.writes";
import * as inquiryWrites from "../queries/inquiries.writes";
import { lastStaffOfCustomer } from "../queries/lead-activity.reads";
import { submitInquiry } from "./submit-inquiry";

/** The excerpt staff see when an email couldn't be read automatically. */
const EXCERPT_CHARS = 1500;

/** The inquiry's message: the boat, the guest's words, the platform thread, and the excerpt on a failed parse. */
function marketplaceLeadMessage(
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
 * A marketplace lead goes to whoever last worked that guest (PORTALS 10.1
 * row 2): the assigned person of their newest other trip or lead, while
 * they're still an admin (a marketplace's lead is KOS's, never a broker's).
 * The new-lead alert, sent after commit, then goes to them. Nobody: it stays
 * unassigned, as before.
 */
async function assignToLastWorker(ctx: Ctx, inquiryId: string, customerId: string): Promise<void> {
  const userId = await lastStaffOfCustomer(ctx.tx, customerId, inquiryId);
  const member = userId ? await adminAssignee(ctx, userId) : null;
  if (!member) return;
  await inquiryWrites.updateInquiry(ctx.tx, inquiryId, { staffUserId: member.userId, updatedAt: ctx.now });
  await logEvent(ctx, {
    inquiryId,
    type: EVENT_TYPES.INQUIRY_ASSIGNED,
    summary: `Inquiry assigned to ${member.name}, who worked with this guest before`,
    before: { staffUserId: null, staffName: null },
    after: { staffUserId: member.userId, staffName: member.name },
  });
}

/**
 * Internal to ingestMarketplaceEmailFlow, not a door's to call: one parsed
 * marketplace email becomes one inquiry, in one transaction with its parse
 * status, assigned to whoever last worked the guest. The email row is locked
 * first, so ingesting the same email twice makes one inquiry.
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
  const label = BOOKING_SOURCE_LABELS[lead.source];
  const { inquiryId, customerId } = await submitInquiry(ctx, {
    contact: {
      name: lead.name ?? `${label} lead (needs review)`,
      email: lead.email,
      relayEmail: lead.relayEmail,
      phone: lead.phone,
      source: "inquiry",
    },
    source: lead.source,
    message: marketplaceLeadMessage(lead, method, {
      subject: email.subject,
      bodyText: input.bodyText,
    }),
    preferredDate: lead.preferredDate,
    guestCount: lead.guestCount,
    inboundEmailId: email.id,
  });
  await assignToLastWorker(ctx, inquiryId, customerId);
  await inboundWrites.setInboundEmailOutcome(ctx.tx, email.id, { parseStatus: method });
  return { inquiryId, created: true };
};
