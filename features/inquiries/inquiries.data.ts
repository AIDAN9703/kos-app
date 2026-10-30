import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { listTimeline } from "@/features/history/queries/events.reads";
import { portalCan, type StaffPortal } from "@/features/trips/staff-portal";
import { createTripSchema, customerRefSchema } from "@/features/trips/trip.validation";
import {
  CHANNELS,
  INQUIRY_CLOSE_REASONS,
  INQUIRY_STATUSES,
  REGION_IDS,
  TIMES_OF_DAY,
} from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { assertInquiryAccess, inquiryScope } from "./inquiry-access";
import type { InquiryPageVM, InquiryRow } from "./inquiry.types";
import * as inquiryReads from "./queries/inquiries.reads";
import * as inquiryUseCases from "./use-cases";
import type { SubmitInquiryInput } from "./use-cases";

/**
 * Leads (rule 5; PORTALS 9.2, 9.3): the lead face (admin
 * /admin/trips/leads/[id], broker /brokers/trips/leads/[id]), Save lead, and
 * what staff do on a lead. The list is Trips' (features/pipeline). A broker
 * sees their own leads and the unassigned ones, and edits only their own
 * (assertInquiryAccess, section 9).
 */

const id = z.string().uuid("That lead id isn't valid.");
const text = (max: number) => z.string().trim().max(max);
/** Optional text: blank or null becomes null. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");

/** A list in a query string: "A,B" or ["A", "B"]. */
const listOf = <T extends [string, ...string[]]>(values: T) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.split(",").filter(Boolean) : v),
    z.array(z.enum(values))
  );

const listSchema = z.object({
  status: listOf([...INQUIRY_STATUSES]).optional(),
  staff: z.union([z.enum(["me", "unassigned"]), z.string().uuid()]).optional(),
  channel: z.enum(CHANNELS).optional(),
  text: text(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * Save lead (PORTALS 6.1 a, 9.4): the New trip or lead door's guest, date and
 * group, with no boat or price yet. The guest is a picked person or a new
 * contact (the composer's customer). A call or a walk-in counts as answered.
 */
const saveLeadSchema = z
  .object({
    customer: customerRefSchema,
    channel: z.enum(CHANNELS),
    preferredDate: localDate.nullish().or(z.literal("").transform(() => null)),
    preferredTimeOfDay: z.enum(TIMES_OF_DAY).nullish(),
    durationHours: z.number().int().min(1).max(23).nullish(),
    durationDays: z.number().int().min(1).max(60).nullish(),
    guestCount: z.number().int().min(1, "At least one guest.").max(1000).nullish(),
    regionId: z.enum(REGION_IDS).nullish(),
    boatId: z.string().uuid().nullish(),
    occasion: optional(200),
    message: optional(5000),
    budgetCents: z.number().int().min(0).max(1_000_000_000_00).nullish(),
    staffUserId: z.string().uuid().nullish(),
    alreadyReplied: z.boolean().optional(),
  })
  .refine(
    (v) =>
      "customerId" in v.customer || v.customer.email || v.customer.phone || v.customer.socialHandle,
    {
      message: "Add an email, a phone or a handle, so we can reach them.",
      path: ["customer"],
    }
  );

/** Channels where staff were talking to the guest when they saved the lead. */
const ANSWERED_CHANNELS: readonly string[] = ["PHONE", "WALK_IN"];

const replySchema = z.object({
  inquiryId: id,
  how: z.enum(["EMAIL", "SMS", "CALL"]),
  text: z.string().trim().min(1, "Write your reply first.").max(5000),
  /** The reply box's one-time key: a double submit sends once. */
  replyKey: z.string().trim().min(8).max(80).optional(),
});

const noteSchema = z.object({
  inquiryId: id,
  content: z.string().trim().min(1, "Write the note first.").max(5000),
});

const closeSchema = z.object({
  inquiryId: id,
  reason: z.enum(INQUIRY_CLOSE_REASONS),
  note: optional(2000),
});

const convertSchema = z.object({
  inquiryId: id,
  // The trip composer's input, without the customer: it's the inquiry's.
  trip: createTripSchema.omit({ customer: true }),
});

/** A page read's id: one that can't be an inquiry is "not found", like one that isn't there. */
function pageId(raw: string): string {
  const parsed = id.safeParse(raw);
  if (!parsed.success) throw new AccessDenied("That lead doesn't exist.", 404);
  return parsed.data;
}

export async function listInquiries(raw: unknown): Promise<{ rows: InquiryRow[]; total: number }> {
  const user = await assertCan({ inquiry: ["view"] });
  const filters = parseOrThrow(listSchema, raw);
  return inquiryReads.listInquiries(db, filters, inquiryScope(user), new Date());
}

/**
 * The lead face (PORTALS 9.3): the lead, its timeline, and what the viewer
 * may do. A broker answers their own or an unassigned one (answering claims
 * it) and changes only their own.
 */
async function readInquiryPage(inquiryId: string): Promise<InquiryPageVM> {
  const { user, inquiry } = await assertInquiryAccess(pageId(inquiryId), "view");
  const timeline = await listTimeline(db, { inquiryId: inquiry.id });
  const viewAll = inquiryScope(user).viewAll;
  const mine = inquiry.staffUserId === user.id;
  const edit = can(user, { inquiry: ["edit"] });
  return {
    ...inquiry,
    timeline,
    canEdit: edit && (viewAll || mine),
    canReply:
      edit &&
      can(user, { inquiry: ["claim"] }) &&
      (viewAll || mine || inquiry.staffUserId === null),
    canAssign: can(user, { inquiry: ["assign"] }),
    viewerId: user.id,
    portal: viewAll ? "admin" : "broker",
  };
}

/** One read per request: the page and its tab title share it. */
export const getInquiryPage = cache(readInquiryPage);

/**
 * Save lead: the New trip or lead door with no boat yet (PORTALS 9.4). The
 * lead is the saver's unless they give it to someone (inquiry:assign). It
 * opens the lead face in the portal it was saved from (`portal`, the
 * route's): an admin saving from /brokers stays under /brokers.
 */
export async function saveLead(
  raw: unknown,
  portal: StaffPortal = "admin"
): Promise<{ inquiryId: string; href: string }> {
  const user = await assertCan({ inquiry: ["create"] });
  const v = parseOrThrow(saveLeadSchema, raw);
  const input: SubmitInquiryInput = {
    ...("customerId" in v.customer
      ? { customerId: v.customer.customerId }
      : {
          contact: {
            name: v.customer.name,
            email: v.customer.email ?? null,
            phone: v.customer.phone ?? null,
            socialHandle: v.customer.socialHandle ?? null,
            company: v.customer.company ?? null,
            source: "staff",
          },
        }),
    channel: v.channel,
    message: v.message,
    regionId: v.regionId ?? null,
    boatId: v.boatId ?? null,
    preferredDate: v.preferredDate ?? null,
    preferredTimeOfDay: v.preferredTimeOfDay ?? null,
    durationHours: v.durationHours ?? null,
    durationDays: v.durationDays ?? null,
    guestCount: v.guestCount ?? null,
    occasion: v.occasion,
    budgetCents: v.budgetCents ?? null,
    staffUserId: v.staffUserId ?? null,
    alreadyReplied: v.alreadyReplied ?? ANSWERED_CHANNELS.includes(v.channel),
  };
  const { inquiryId } = await runUseCase(inquiryUseCases.submitInquiry, input, staffActor(user));
  // The admin's lead face for someone who sees every lead, saving from /admin
  // (portalCan); a broker, or anyone saving from /brokers, stays under /brokers.
  const base = portalCan(user, portal, { inquiry: ["view-all"] })
    ? "/admin/trips/leads"
    : "/brokers/trips/leads";
  return { inquiryId, href: `${base}/${inquiryId}` };
}

export async function claimInquiry(inquiryId: string): Promise<void> {
  const input = { inquiryId: parseOrThrow(id, inquiryId) };
  const { user } = await assertInquiryAccess(input.inquiryId, "claim");
  await runUseCase(inquiryUseCases.claimInquiry, input, staffActor(user));
}

/** Null unassigns. */
export async function assignInquiry(inquiryId: string, userId: string | null): Promise<void> {
  const input = {
    inquiryId: parseOrThrow(id, inquiryId),
    staffUserId: parseOrThrow(z.string().uuid("Pick an admin or a broker.").nullable(), userId),
  };
  const { user } = await assertInquiryAccess(input.inquiryId, "assign");
  await runUseCase(inquiryUseCases.assignInquiry, input, staffActor(user));
}

/**
 * Reply (PORTALS 6.1 b): email or text the guest from the lead, or log a
 * call. Replying claims an unassigned lead, so a broker may answer their own
 * or an unassigned one ("claim" access); an admin any.
 */
export async function replyToLead(raw: unknown): Promise<void> {
  const input = parseOrThrow(replySchema, raw);
  const { user } = await assertInquiryAccess(input.inquiryId, "claim");
  await runUseCase(inquiryUseCases.replyToLead, input, staffActor(user));
}

export async function addInquiryNote(raw: unknown): Promise<void> {
  const input = parseOrThrow(noteSchema, raw);
  const { user } = await assertInquiryAccess(input.inquiryId, "edit");
  await runUseCase(inquiryUseCases.addInquiryNote, input, staffActor(user));
}

export async function closeInquiry(raw: unknown): Promise<void> {
  const input = parseOrThrow(closeSchema, raw);
  const { user } = await assertInquiryAccess(input.inquiryId, "edit");
  await runUseCase(inquiryUseCases.closeInquiry, input, staffActor(user));
}

export async function reopenInquiry(inquiryId: string): Promise<void> {
  const input = { inquiryId: parseOrThrow(id, inquiryId) };
  const { user } = await assertInquiryAccess(input.inquiryId, "edit");
  await runUseCase(inquiryUseCases.reopenInquiry, input, staffActor(user));
}

/**
 * Starts a trip from the inquiry (rule 5.1): the trip composer sends the trip
 * without a customer, since it's the inquiry's. One transaction: the trip,
 * the inquiry Converted, and the event.
 */
export async function convertInquiry(raw: unknown): Promise<{ tripId: string; number: number }> {
  const input = parseOrThrow(convertSchema, raw);
  const { user } = await assertInquiryAccess(input.inquiryId, "edit");
  return runUseCase(inquiryUseCases.convertInquiry, input, staffActor(user));
}
