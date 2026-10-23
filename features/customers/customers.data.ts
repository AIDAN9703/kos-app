import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { listTimeline, type TimelineItem } from "@/features/history/queries/events.reads";
import { inquiryScope } from "@/features/inquiries/inquiry-access";
import type { InquiryRow } from "@/features/inquiries/inquiry.types";
import { listInquiries } from "@/features/inquiries/queries/inquiries.reads";
import { attentionFlagsFor } from "@/features/trips/board.searchParams";
import type { BoardRow } from "@/features/trips/board.types";
import { getBoardRows } from "@/features/trips/queries/trip-views.reads";
import { listTripIds } from "@/features/trips/queries/trips.reads";
import { phoneDigits } from "@/shared/domain/contact";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import type { CustomerOption, CustomerRow } from "./customer.types";
import { getCustomer, listCustomers as readCustomers, searchCustomers } from "./queries/customers.reads";
import { updateCustomerDetails } from "./use-cases";

/**
 * Customers (rule 2.1): everyone KOS deals with, account or not. The list,
 * one customer's page, editing their details, and the trip composer's picker.
 * Staff (customer:view, customer:edit); a broker's view of a customer's trips
 * and inquiries keeps to their own and the unassigned ones, without owner pay,
 * and gets no timeline (it carries every trip's payments and messages).
 */

/** One customer's page. */
export interface CustomerPageVM {
  customer: Pick<
    CustomerRow,
    | "id"
    | "name"
    | "email"
    | "phone"
    | "relayEmail"
    | "company"
    | "socialHandle"
    | "notes"
    | "source"
    | "stripeCustomerId"
    | "marketingConsentAt"
    | "marketingConsentSource"
    | "marketingUnsubscribedAt"
    | "smsConsentAt"
    | "smsConsentSource"
    | "smsOptedOutAt"
    | "createdAt"
    | "updatedAt"
  >;
  hasAccount: boolean;
  /** Their trips, newest first (the viewer's scope). */
  trips: BoardRow[];
  /** Their inquiries, newest first (the viewer's scope). */
  inquiries: InquiryRow[];
  /** Empty unless the viewer sees every trip and inquiry. */
  timeline: TimelineItem[];
  canEdit: boolean;
}

/** How many trips and inquiries the page lists. */
const PAGE_LIMIT = 50;
/** How many inbox search matches are kept to this customer (listInquiries pages up to 200). */
const INQUIRY_SEARCH_LIMIT = 200;

const id = z.string().uuid("That customer id isn't valid.");
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

const listSchema = z.object({
  text: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** A field left out stays as it is; a blank one is cleared (the use case checks name and email). */
const updateSchema = z.object({
  customerId: id,
  patch: z
    .object({
      name: z.string().trim().min(1, "A customer needs a name.").max(200).optional(),
      email: optional(320).refine(
        (v) => v == null || z.string().email().safeParse(v).success,
        "That email isn't valid."
      ),
      phone: optional(40),
      company: optional(200),
      socialHandle: optional(100),
      notes: optional(5000),
    })
    .strict(),
});

export async function listCustomers(raw: unknown): Promise<{ rows: CustomerRow[]; total: number }> {
  await assertCan({ customer: ["view"] });
  return readCustomers(db, parseOrThrow(listSchema, raw));
}

/**
 * The customer page. Their inquiries are found through the inbox's search
 * (their email, else their relay address, else their phone, else their name)
 * and kept to this customer.
 */
export async function getCustomerPage(customerId: string): Promise<CustomerPageVM> {
  const user = await assertCan({ customer: ["view"] });
  const parsed = id.safeParse(customerId);
  const row = parsed.success ? await getCustomer(db, parsed.data) : null;
  if (!row) throw new AccessDenied("That customer doesn't exist.", 404);

  const scope = { userId: user.id, viewAll: can(user, { trip: ["view-all"] }) };
  const canSeeTrips = can(user, { trip: ["view"] });
  const canSeeInquiries = can(user, { inquiry: ["view"] });
  const flags = attentionFlagsFor(can(user, { trip: ["view-economics"] }));
  const now = new Date();

  // Newest first, so a repeat customer's latest and upcoming trips are the ones listed.
  const tripIds = canSeeTrips
    ? (await listTripIds(db, { customerId: row.id, sort: "created", page: 1, pageSize: PAGE_LIMIT }, scope)).ids
    : [];
  const trips = (tripIds.length > 0 ? await getBoardRows(db, tripIds, now, await getPolicy(db)) : []).map((t) => ({
    ...t,
    attention: t.attention.filter((f) => flags.includes(f)),
  }));

  const searchText = row.email ?? row.relayEmail ?? phoneDigits(row.phone) ?? row.name;
  const inquiries = canSeeInquiries
    ? (
        await listInquiries(
          db,
          { text: searchText, page: 1, pageSize: INQUIRY_SEARCH_LIMIT },
          inquiryScope(user),
          now
        )
      ).rows
        .filter((i) => i.customerId === row.id)
        .slice(0, PAGE_LIMIT)
    : [];

  // The timeline carries every trip's and inquiry's events and messages, so
  // only a viewer who sees all of them gets it.
  const seesEverything = scope.viewAll && can(user, { inquiry: ["view-all"] });
  const timeline = seesEverything ? await listTimeline(db, { customerId: row.id }) : [];

  return {
    customer: {
      id: row.id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      relayEmail: row.relayEmail,
      company: row.company,
      socialHandle: row.socialHandle,
      notes: row.notes,
      source: row.source,
      stripeCustomerId: row.stripeCustomerId,
      marketingConsentAt: row.marketingConsentAt,
      marketingConsentSource: row.marketingConsentSource,
      marketingUnsubscribedAt: row.marketingUnsubscribedAt,
      smsConsentAt: row.smsConsentAt,
      smsConsentSource: row.smsConsentSource,
      smsOptedOutAt: row.smsOptedOutAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    },
    hasAccount: row.userId !== null,
    trips,
    inquiries,
    timeline,
    canEdit: can(user, { customer: ["edit"] }),
  };
}

export async function updateCustomer(raw: unknown): Promise<void> {
  const user = await assertCan({ customer: ["edit"] });
  const input = parseOrThrow(updateSchema, raw);
  await runUseCase(updateCustomerDetails, input, staffActor(user));
}

/** The trip composer's customer picker. */
export async function searchCustomersForComposer(text: string): Promise<CustomerOption[]> {
  await assertCan({ customer: ["view"] });
  const query = parseOrThrow(z.string().trim().max(200), text);
  return query ? searchCustomers(db, query, 10) : [];
}
