import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { reachesCustomer } from "@/features/customers/use-cases/broker-clients";
import { timelineForViewer } from "@/features/history/domain/timeline-for-viewer";
import { listTimeline, type TimelineItem } from "@/features/history/queries/events.reads";
import { hideOtherBrokers } from "@/features/trips/domain/hide-brokers";
import { ownTripsOnly } from "@/features/trips/domain/hide-trip-refs";
import { getOtherBrokerNames } from "@/features/trips/queries/trip-page-extras.reads";
import { portalCan, type StaffPortal } from "@/features/trips/staff-portal";
import { createTripSchema, customerRefSchema } from "@/features/trips/trip.validation";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import {
  BOOKING_SOURCES,
  INQUIRY_CLOSE_REASONS,
  INQUIRY_STATUSES,
  TIMES_OF_DAY,
  type BookingSource,
} from "@/shared/domain/values";
import { staffActor } from "@/shared/lib/auth/actor";
import { moneyLens } from "@/shared/lib/auth/money-access";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import { regionIdSchema } from "@/shared/lib/validation/common";
import { assertInquiryAccess, inquiryScope } from "./inquiry-access";
import type { InquiryPageVM, InquiryRow } from "./inquiry.types";
import * as inquiryReads from "./queries/inquiries.reads";
import * as inquiryUseCases from "./use-cases";
import type { SubmitInquiryInput } from "./use-cases";

/**
 * Leads (rule 5; PORTALS 9.2, 9.3): the lead face (admin
 * /admin/trips/leads/[id], broker /brokers/trips/leads/[id]), Save lead, and
 * what staff do on a lead. The list is Trips' (features/pipeline). A broker
 * sees and works only their own leads (assertInquiryAccess, section 9).
 */

const id = z.string().guid("That lead id isn't valid.");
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
  staff: z.union([z.enum(["me", "unassigned"]), z.string().guid()]).optional(),
  source: z.enum(BOOKING_SOURCES).optional(),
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
    source: z.enum(BOOKING_SOURCES),
    preferredDate: localDate.nullish().or(z.literal("").transform(() => null)),
    preferredTimeOfDay: z.enum(TIMES_OF_DAY).nullish(),
    durationHours: z.number().int().min(1).max(23).nullish(),
    durationDays: z.number().int().min(1).max(60).nullish(),
    guestCount: z.number().int().min(1, "At least one guest.").max(1000).nullish(),
    regionId: regionIdSchema.nullish(),
    boatId: z.string().guid().nullish(),
    occasion: optional(200),
    message: optional(5000),
    budgetCents: z.number().int().min(0).max(1_000_000_000_00).nullish(),
    staffUserId: z.string().guid().nullish(),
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

/**
 * Sources where staff were talking to the guest when they saved the lead (a call). Not DIRECT:
 * it also covers an email, text or DM still waiting on a reply, which must stay reply-due.
 */
const ANSWERED_SOURCES: readonly BookingSource[] = ["PHONE"];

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

/** How a broker's lead reads once it became a trip that isn't theirs (the trip isn't named). */
const BECAME_TEAM_TRIP = "Became a trip the KOS team handles";

/**
 * A lead's timeline for its broker (rule 13.4): the team's alert emails go,
 * no raw data reaches the page (an item keeps only its channel), and another
 * broker who had the lead reads "another broker" (`otherBrokers`). When it
 * became a trip they can't open (`tripHidden`), the trip's own line goes and
 * the conversion names no trip.
 */
function brokerTimeline(
  items: readonly TimelineItem[],
  otherBrokers: readonly string[],
  tripHidden: boolean
): TimelineItem[] {
  return hideOtherBrokers(
    items
      .filter((i) => !(i.kind === "message" && i.type === "team.alert"))
      .filter((i) => !(tripHidden && i.type === EVENT_TYPES.TRIP_CREATED))
      .map((i) => ({
        ...i,
        summary:
          tripHidden && i.type === EVENT_TYPES.INQUIRY_CONVERTED ? BECAME_TEAM_TRIP : i.summary,
        data: { channel: (i.data as { channel?: string } | null)?.channel ?? null },
      })),
    otherBrokers
  );
}

/**
 * The lead face (PORTALS 9.3): the lead, its timeline, and what the viewer
 * may do. Only an admin or the lead's own broker gets this far. A broker's
 * lead that became a trip they can't open (assertInquiryAccess) is theirs
 * to read only; one whose guest is no longer their client can't be built.
 * Its timeline carries only the money the viewer may see (timelineForViewer).
 */
async function readInquiryPage(inquiryId: string): Promise<InquiryPageVM> {
  const { user, inquiry } = await assertInquiryAccess(pageId(inquiryId), "view");
  const admin = inquiryScope(user).viewAll;
  const tripHidden = inquiry.status === "CONVERTED" && inquiry.convertedTripId === null;
  const canEdit = can(user, { inquiry: ["edit"] }) && !tripHidden;
  const open = inquiry.status === "NEW" || inquiry.status === "REPLIED";
  const timeline = timelineForViewer(
    await listTimeline(db, { inquiryId: inquiry.id }),
    moneyLens((request) => can(user, request))
  );
  return {
    ...inquiry,
    timeline: admin
      ? timeline
      : brokerTimeline(
          timeline,
          await getOtherBrokerNames(db, { inquiryId: inquiry.id }, user.id),
          tripHidden
        ),
    canEdit,
    // Build the trip opens the composer, whose door is trip:create.
    canBuild:
      canEdit &&
      open &&
      can(user, { trip: ["create"] }) &&
      (await reachesCustomer(db, staffActor(user), inquiry.customerId)),
    canAssign: can(user, { inquiry: ["assign"] }),
    viewerId: user.id,
    portal: admin ? "admin" : "broker",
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
    source: v.source,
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
    alreadyReplied: v.alreadyReplied ?? ANSWERED_SOURCES.includes(v.source),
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
    staffUserId: parseOrThrow(
      z.string().guid("Pick someone on the KOS team, or the guest's own broker.").nullable(),
      userId
    ),
  };
  const { user } = await assertInquiryAccess(input.inquiryId, "assign");
  await runUseCase(inquiryUseCases.assignInquiry, input, staffActor(user));
}

/**
 * Reply (PORTALS 6.1 b): email or text the guest from the lead, or log a
 * call. A broker answers their own; an admin any, and answering an
 * unassigned one claims it.
 */
export async function replyToLead(raw: unknown): Promise<void> {
  const input = parseOrThrow(replySchema, raw);
  const { user } = await assertInquiryAccess(input.inquiryId, "edit");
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
  // A broker's clash names only their own trip (features/trips/domain/hide-trip-refs).
  return ownTripsOnly(can(user, { trip: ["view-all"] }), () =>
    runUseCase(inquiryUseCases.convertInquiry, input, staffActor(user))
  );
}
