import {
  cleanContact,
  findOrCreateCustomer,
  type CleanContact,
  type CustomerMatch,
  type FindOrCreateCustomerInput,
} from "@/features/customers/use-cases/find-or-create-customer";
import { getCustomer } from "@/features/customers/queries/customers.reads";
import { brokerOf, reachesCustomer } from "@/features/customers/use-cases/broker-clients";
import { logEvent } from "@/features/history/log";
import { alertTeam, type TeamAlert } from "@/features/messaging/alerts";
import { sendMessage } from "@/features/messaging/send";
import { assigneeForNew } from "@/features/pipeline/use-cases/assignee";
import { assertRegionTakesNew } from "@/features/settings/use-cases/region-guard";
import { MARKETPLACE_REFUSED } from "@/features/trips/domain/pricing";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { LocalDate } from "@/shared/domain/local-time";
import { RULES } from "@/shared/domain/policy";
import {
  isMarketplace,
  type BookingSource,
  type PreferredTimeOfDay,
  type RegionId,
  type WebsiteForm,
} from "@/shared/domain/values";
import { actorFields, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { blankToNull } from "@/shared/lib/utils/general-utils";
import type { InquiryRow } from "../inquiry.types";
import { getInquiry } from "../queries/inquiries.reads";
import * as inquiryWrites from "../queries/inquiries.writes";

export interface SubmitInquiryInput {
  /** Who asked: found by email or phone, or made (forms, emails, a new contact in Save lead)… */
  contact?: FindOrCreateCustomerInput;
  /** …or a person staff picked (Save lead). */
  customerId?: string | null;
  source: BookingSource;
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

/**
 * The team email for a new inquiry (rule 14.5). One a broker added names
 * them (`broker`), and never goes back to whoever added it (`madeBy`).
 */
function newInquiryAlert(
  i: InquiryRow,
  input: SubmitInquiryInput,
  by: { madeBy: string | null; broker: string | null }
): TeamAlert {
  const source = input.websiteForm
    ? `${BOOKING_SOURCE_LABELS[i.source]} (${input.websiteForm.toLowerCase().replaceAll("_", " ")} form)`
    : BOOKING_SOURCE_LABELS[i.source];
  return {
    kind: "new_inquiry",
    subject: `New lead: ${i.customerName}`,
    heading: `New lead from ${source}`,
    lines: [
      { label: "Added by", value: by.broker },
      { label: "Guest", value: i.customerName },
      { label: "Email", value: i.customerEmail },
      { label: "Phone", value: i.customerPhone },
      { label: "Date", value: i.preferredDate },
      { label: "Guests", value: i.guestCount === null ? null : String(i.guestCount) },
      { label: "Occasion", value: i.occasion },
      { label: "Boat", value: i.boatName },
      { label: "Message", value: i.message },
    ],
    // Team alerts carry no amounts: the budget is on the lead.
    ...(i.budgetCents === null ? {} : { figures: "lead" as const }),
    inquiryId: i.id,
    dedupeKey: `team:new_inquiry:${i.id}`,
    madeBy: by.madeBy,
  };
}

/**
 * A new inquiry (rule 5.1), from any actor: a public form (SYSTEM), a
 * marketplace email (SYSTEM), or staff logging a call or a DM (STAFF, needs
 * inquiry:create, inquiry:assign to give it to someone else, and the team's
 * trip:discount for a marketplace's source, as createTrip). Who it's
 * assigned to is assigneeForNew's: a broker's client's lead goes to that
 * broker, any other staff-logged one to its logger or the admin they give it
 * to, and a form's or an email's stays Unassigned. A broker picks or matches
 * only their own clients (broker-clients.ts). `alreadyReplied` logs one that
 * staff have answered.
 *
 * After commit: the guest's "we got your question" (not for marketplace leads,
 * whom KOS answers through the platform, nor when staff already replied) and
 * the team alert, which never goes to the staff member who added it.
 */
export const submitInquiry: UseCase<
  SubmitInquiryInput,
  { inquiryId: string; customerId: string }
> = async (ctx, input) => {
  if (ctx.actor.kind === "STAFF") {
    requireActorCan(ctx.actor, { inquiry: ["create"] });
    if (input.staffUserId && input.staffUserId !== ctx.actor.userId) {
      requireActorCan(
        ctx.actor,
        { inquiry: ["assign"] },
        "Only an admin can give an inquiry to someone else."
      );
    }
    if (isMarketplace(input.source)) {
      requireActorCan(ctx.actor, { trip: ["discount"] }, MARKETPLACE_REFUSED);
    }
  } else if (input.staffUserId) {
    // A form or an email arrives unassigned; only staff assign it.
    throw new AccessDenied("Only staff can assign a lead.", 403);
  }
  const preferredDate = blankToNull(input.preferredDate);
  if (preferredDate !== null && !isLocalDate(preferredDate)) {
    throw new InvalidFields({ preferredDate: ["Pick a date."] });
  }
  const guestCount = positiveOrNull("guestCount", input.guestCount);
  const durationHours = positiveOrNull("durationHours", input.durationHours);
  const durationDays = positiveOrNull("durationDays", input.durationDays);
  const budgetCents = positiveOrNull("budgetCents", input.budgetCents, true);
  // A switched-off region takes no new leads (Settings > Regions).
  await assertRegionTakesNew(
    ctx.tx,
    input.regionId,
    "leads",
    ctx.actor.kind === "STAFF" ? "staff" : "public"
  );

  let customerId: string;
  let matchedBy: CustomerMatch | null = null;
  if (input.customerId) {
    // Only staff pick a person; a form or an email always gives a contact.
    if (ctx.actor.kind !== "STAFF") throw new AccessDenied("Only staff can pick the guest.", 403);
    const picked = await getCustomer(ctx.tx, input.customerId);
    if (!picked || !(await reachesCustomer(ctx.tx, ctx.actor, picked.id))) {
      throw new InvalidFields({ customer: ["That person doesn't exist."] });
    }
    customerId = picked.id;
  } else if (input.contact) {
    ({ customerId, matchedBy } = await findOrCreateCustomer(ctx, {
      ...input.contact,
      source: input.contact.source || "inquiry",
    }));
  } else {
    throw new InvalidFields({
      customer: ["Pick the guest, or add their name and how to reach them."],
    });
  }

  // The assignee gets the team alert and the inquiry.
  const assignee = await assigneeForNew(ctx, {
    customerId,
    source: input.source,
    requested: input.staffUserId,
    matchedBy,
  });
  const staffUserId = assignee?.userId ?? null;
  const alreadyReplied = input.alreadyReplied === true;
  const { id: inquiryId } = await inquiryWrites.insertInquiry(ctx.tx, {
    customerId,
    source: input.source,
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
  let given: Omit<CleanContact, "digits"> | null = null;
  if (input.contact) {
    const { digits: _digits, ...rest } = cleanContact(input.contact);
    given = rest;
  }
  await logEvent(ctx, {
    inquiryId,
    customerId,
    type: EVENT_TYPES.INQUIRY_RECEIVED,
    summary: `Inquiry received: ${BOOKING_SOURCE_LABELS[input.source]}`,
    content: inquiry.message,
    channel: input.source,
    data: {
      source: input.source,
      websiteForm: input.websiteForm ?? null,
      staffUserId,
      alreadyReplied,
      inboundEmailId: input.inboundEmailId ?? null,
      contact: given,
    },
  });

  if (inquiry.customerEmail && !alreadyReplied && !isMarketplace(input.source)) {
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
  const alert = newInquiryAlert(inquiry, input, {
    madeBy: ctx.actor.kind === "STAFF" ? ctx.actor.userId : null,
    broker: brokerOf(ctx.actor) === null ? null : (assignee?.name ?? null),
  });
  ctx.after(() => alertTeam(alert));

  return { inquiryId, customerId };
};
