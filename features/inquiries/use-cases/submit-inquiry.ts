import {
  cleanContact,
  findOrCreateCustomer,
  type FindOrCreateCustomerInput,
} from "@/features/customers/use-cases/find-or-create-customer";
import { logEvent } from "@/features/history/log";
import { alertTeam } from "@/features/messaging/alerts";
import { sendMessage } from "@/features/messaging/send";
import { CHANNEL_LABELS } from "@/features/trips/trip-presentation";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { LocalDate } from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import {
  MARKETPLACE_CHANNELS,
  type Channel,
  type PreferredTimeOfDay,
  type RegionId,
  type WebsiteForm,
} from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { formatCents } from "@/shared/money";
import type { InquiryRow } from "../inquiry.types";
import { findStaffMember, getInquiry } from "../queries/inquiries.reads";
import * as inquiryWrites from "../queries/inquiries.writes";

export interface SubmitInquiryInput {
  contact: FindOrCreateCustomerInput;
  channel: Channel;
  websiteForm?: WebsiteForm | null;
  message?: string | null;
  boatId?: string | null;
  regionId?: RegionId | null;
  preferredDate?: LocalDate | null;
  dateFlexible?: boolean;
  preferredTimeOfDay?: PreferredTimeOfDay | null;
  durationHours?: number | null;
  durationDays?: number | null;
  guestCount?: number | null;
  occasion?: string | null;
  destination?: string | null;
  budgetCents?: number | null;
  staffUserId?: string | null;
  alreadyReplied?: boolean;
  inboundEmailId?: string | null;
}

function blankToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** A positive whole number, or null. Anything else is a form bug, reported per field. */
function positiveOrNull(
  field: string,
  value: number | null | undefined,
  zeroOk = false
): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < (zeroOk ? 0 : 1)) {
    throw new InvalidFields({ [field]: ["Enter a whole number above zero."] });
  }
  return value;
}

function isLocalDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

const isMarketplace = (channel: Channel) =>
  (MARKETPLACE_CHANNELS as readonly Channel[]).includes(channel);

/** The team email for a new inquiry (rule 14.5). */
function newInquiryAlert(i: InquiryRow, input: SubmitInquiryInput) {
  const source = input.websiteForm
    ? `${CHANNEL_LABELS[i.channel]} (${input.websiteForm.toLowerCase().replaceAll("_", " ")} form)`
    : CHANNEL_LABELS[i.channel];
  return {
    kind: "new_inquiry",
    subject: `New inquiry: ${i.customerName}`,
    heading: `New inquiry from ${source}`,
    lines: [
      { label: "Customer", value: i.customerName },
      { label: "Email", value: i.customerEmail },
      { label: "Phone", value: i.customerPhone },
      { label: "Date", value: i.preferredDate },
      { label: "Guests", value: i.guestCount === null ? null : String(i.guestCount) },
      { label: "Boat", value: i.boatName },
      { label: "Budget", value: i.budgetCents === null ? null : formatCents(i.budgetCents) },
      { label: "Message", value: i.message },
    ],
    inquiryId: i.id,
    dedupeKey: `team:new_inquiry:${i.id}`,
  };
}

/**
 * A new inquiry (rule 5.1), from any actor: a public form (SYSTEM), a
 * marketplace email (SYSTEM), or staff logging a call or a DM (STAFF, needs
 * inquiry:create; the inquiry is theirs unless they give someone else, which
 * needs inquiry:assign). `alreadyReplied` logs one that staff have answered.
 *
 * After commit: the guest's "we got your question" (not for marketplace leads,
 * whom KOS answers through the platform, nor when staff already replied) and
 * the team alert.
 */
export const submitInquiry: UseCase<
  SubmitInquiryInput,
  { inquiryId: string; customerId: string }
> = async (ctx, input) => {
  let staffUserId = input.staffUserId ?? null;
  if (ctx.actor.kind === "STAFF") {
    requireActorCan(ctx.actor, { inquiry: ["create"] });
    if (staffUserId === null) staffUserId = ctx.actor.userId;
    else if (staffUserId !== ctx.actor.userId) {
      requireActorCan(
        ctx.actor,
        { inquiry: ["assign"] },
        "Only an admin can give an inquiry to someone else."
      );
      // The owner gets the team alert and the inquiry: an admin or a broker, as assignInquiry checks.
      if (!(await findStaffMember(ctx.tx, staffUserId))) {
        throw new InvalidFields({ staffUserId: ["Pick an admin or a broker."] });
      }
    }
  } else if (staffUserId !== null) {
    // A form or an email arrives unassigned; only staff choose an owner.
    throw new AccessDenied("Only staff can give an inquiry an owner.", 403);
  }
  const preferredDate = blankToNull(input.preferredDate);
  if (preferredDate !== null && !isLocalDate(preferredDate)) {
    throw new InvalidFields({ preferredDate: ["Pick a date."] });
  }
  const guestCount = positiveOrNull("guestCount", input.guestCount);
  const durationHours = positiveOrNull("durationHours", input.durationHours);
  const durationDays = positiveOrNull("durationDays", input.durationDays);
  const budgetCents = positiveOrNull("budgetCents", input.budgetCents, true);

  const { customerId } = await findOrCreateCustomer(ctx, {
    ...input.contact,
    source: input.contact.source || "inquiry",
  });

  const alreadyReplied = input.alreadyReplied === true;
  const { id: inquiryId } = await inquiryWrites.insertInquiry(ctx.tx, {
    customerId,
    channel: input.channel,
    websiteForm: input.websiteForm ?? null,
    status: alreadyReplied ? "REPLIED" : "NEW",
    message: blankToNull(input.message),
    regionId: input.regionId ?? null,
    boatId: input.boatId ?? null,
    preferredDate,
    dateFlexible: input.dateFlexible ?? false,
    preferredTimeOfDay: input.preferredTimeOfDay ?? null,
    durationHours,
    durationDays,
    guestCount,
    occasion: blankToNull(input.occasion),
    destination: blankToNull(input.destination),
    budgetCents,
    staffUserId,
    firstRepliedAt: alreadyReplied ? ctx.now : null,
    createdByUserId: actorFields(ctx.actor).actorUserId,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  if (input.inboundEmailId) {
    await inquiryWrites.linkInboundEmail(ctx.tx, input.inboundEmailId, inquiryId);
  }

  const inquiry = await getInquiry(ctx.tx, inquiryId);
  if (!inquiry) throw new Error(`Inquiry ${inquiryId} vanished inside its own transaction.`);
  // The contact as given: a form doesn't change an existing customer's details
  // (findOrCreateCustomer), so staff see here what the sender typed.
  const { digits: _digits, ...given } = cleanContact(input.contact);
  await logEvent(ctx, {
    inquiryId,
    customerId,
    type: EVENT_TYPES.INQUIRY_RECEIVED,
    summary: `Inquiry received: ${CHANNEL_LABELS[input.channel]}`,
    content: inquiry.message,
    channel: input.channel,
    data: {
      channel: input.channel,
      websiteForm: input.websiteForm ?? null,
      staffUserId,
      alreadyReplied,
      inboundEmailId: input.inboundEmailId ?? null,
      contact: given,
    },
  });

  if (inquiry.customerEmail && !alreadyReplied && !isMarketplace(input.channel)) {
    const to = { address: inquiry.customerEmail, name: inquiry.customerName };
    const data = {
      name: inquiry.customerName,
      boatName: inquiry.boatName,
      preferredDate: inquiry.preferredDate,
      replyWithinHours: RULES.inquiryReplyHours,
    };
    ctx.after(() =>
      sendMessage({
        dedupeKey: `inquiry_received:${inquiryId}`,
        channel: "EMAIL",
        template: "guest.inquiry_received",
        data,
        to,
        audience: "guest",
        links: { customerId, inquiryId },
      })
    );
  }
  const alert = newInquiryAlert(inquiry, input);
  ctx.after(() => alertTeam(alert));

  return { inquiryId, customerId };
};
