import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { listTimeline } from "@/features/history/queries/events.reads";
import { createTripSchema } from "@/features/trips/trip.validation";
import {
  CHANNELS,
  CONTACT_METHODS,
  INQUIRY_CLOSE_REASONS,
  INQUIRY_STATUSES,
  REGION_IDS,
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
 * The inquiry inbox (admin /admin/trips/leads, broker /brokers/inquiries): the
 * list, one inquiry's page, and what staff do there (rule 5). A broker sees
 * their own inquiries and the unassigned ones, and edits only their own
 * (assertInquiryAccess, section 9).
 */

const id = z.string().uuid("That inquiry id isn't valid.");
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

/** Staff logging a call, a text, a DM or a walk-in (rule 5.1). */
const logSchema = z
  .object({
    name: z.string().trim().min(1, "Enter their name.").max(200),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(320)
      .nullish()
      .transform((v) => v || null)
      .refine((v) => v === null || z.string().email().safeParse(v).success, "That email isn't valid."),
    phone: optional(40),
    socialHandle: optional(100),
    channel: z.enum(CHANNELS),
    message: optional(5000),
    regionId: z.enum(REGION_IDS).nullish(),
    preferredDate: localDate.nullish().or(z.literal("").transform(() => null)),
    guestCount: z.number().int().min(1, "At least one guest.").max(1000).nullish(),
    occasion: optional(200),
    budgetCents: z.number().int().min(0).max(1_000_000_000_00).nullish(),
    staffUserId: z.string().uuid().nullish(),
    alreadyReplied: z.boolean().optional(),
  })
  .refine((v) => v.email || v.phone || v.socialHandle, {
    message: "Add an email, a phone or a handle, so we can reach them.",
    path: ["email"],
  });

const replySchema = z.object({
  inquiryId: id,
  method: z.enum(CONTACT_METHODS),
  summary: z.string().trim().min(1, "Say what you told them.").max(5000),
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
  if (!parsed.success) throw new AccessDenied("That inquiry doesn't exist.", 404);
  return parsed.data;
}

export async function listInquiries(raw: unknown): Promise<{ rows: InquiryRow[]; total: number }> {
  const user = await assertCan({ inquiry: ["view"] });
  const filters = parseOrThrow(listSchema, raw);
  return inquiryReads.listInquiries(db, filters, inquiryScope(user), new Date());
}

export async function getInquiryPage(inquiryId: string): Promise<InquiryPageVM> {
  const { user, inquiry } = await assertInquiryAccess(pageId(inquiryId), "view");
  const timeline = await listTimeline(db, { inquiryId: inquiry.id });
  const viewAll = inquiryScope(user).viewAll;
  return {
    ...inquiry,
    timeline,
    canEdit: can(user, { inquiry: ["edit"] }) && (viewAll || inquiry.staffUserId === user.id),
    canAssign: can(user, { inquiry: ["assign"] }),
  };
}

/** Staff log an inquiry that came by phone, text, email or in person. */
export async function logInquiry(raw: unknown): Promise<{ inquiryId: string; customerId: string }> {
  const user = await assertCan({ inquiry: ["create"] });
  const v = parseOrThrow(logSchema, raw);
  const input: SubmitInquiryInput = {
    contact: {
      name: v.name,
      email: v.email,
      phone: v.phone,
      socialHandle: v.socialHandle,
      source: "staff",
    },
    channel: v.channel,
    message: v.message,
    regionId: v.regionId ?? null,
    preferredDate: v.preferredDate ?? null,
    guestCount: v.guestCount ?? null,
    occasion: v.occasion,
    budgetCents: v.budgetCents ?? null,
    staffUserId: v.staffUserId ?? null,
    alreadyReplied: v.alreadyReplied ?? false,
  };
  return runUseCase(inquiryUseCases.submitInquiry, input, staffActor(user));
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

export async function recordInquiryReply(raw: unknown): Promise<void> {
  const input = parseOrThrow(replySchema, raw);
  const { user } = await assertInquiryAccess(input.inquiryId, "edit");
  await runUseCase(inquiryUseCases.recordInquiryReply, input, staffActor(user));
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
