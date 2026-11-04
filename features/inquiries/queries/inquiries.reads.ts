import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import { boats, customers, inquiries, trips, users } from "@/database/schema";
import { replyDueAt } from "@/features/inquiries/domain/inquiry-status";
import { parseRoles } from "@/shared/lib/auth/permissions";
import { isUuid } from "@/shared/lib/utils/general-utils";
import type { RegionId } from "@/shared/domain/values";
import type { InquiryFilters, InquiryRow, StaffScope } from "../inquiry.types";

/**
 * Inquiry reads. Every read returns InquiryRow: the inquiry with its
 * customer's contact, the boat's and staff owner's names, the trip it became,
 * and whether the promised reply is overdue (rule 5.3).
 */

const staff = alias(users, "inquiry_staff");

/** The columns behind InquiryRow (`dbNow` is the database clock, for reads without a `now`). */
const rowColumns = {
  id: inquiries.id,
  status: inquiries.status,
  channel: inquiries.channel,
  websiteForm: inquiries.websiteForm,
  customerId: inquiries.customerId,
  customerName: customers.name,
  customerEmail: customers.email,
  customerPhone: customers.phone,
  smsConsentAt: customers.smsConsentAt,
  smsOptedOutAt: customers.smsOptedOutAt,
  message: inquiries.message,
  boatId: inquiries.boatId,
  boatName: boats.name,
  boatImage: boats.mainImage,
  regionId: inquiries.regionId,
  preferredDate: inquiries.preferredDate,
  dateFlexible: inquiries.dateFlexible,
  preferredTimeOfDay: inquiries.preferredTimeOfDay,
  durationHours: inquiries.durationHours,
  durationDays: inquiries.durationDays,
  guestCount: inquiries.guestCount,
  occasion: inquiries.occasion,
  destination: inquiries.destination,
  budgetCents: inquiries.budgetCents,
  staffUserId: inquiries.staffUserId,
  staffName: staff.name,
  firstRepliedAt: inquiries.firstRepliedAt,
  convertedTripId: trips.id,
  closeReason: inquiries.closeReason,
  createdByUserId: inquiries.createdByUserId,
  createdAt: inquiries.createdAt,
  dbNow: sql<Date>`now()`.mapWith((v: string | Date) => new Date(v)),
};

function baseQuery(q: Queryable) {
  return q
    .select(rowColumns)
    .from(inquiries)
    .innerJoin(customers, eq(customers.id, inquiries.customerId))
    .leftJoin(boats, eq(boats.id, inquiries.boatId))
    .leftJoin(staff, eq(staff.id, inquiries.staffUserId))
    .leftJoin(trips, eq(trips.inquiryId, inquiries.id));
}

/** Not replied to and past the promised reply time. */
export function isReplyOverdue(
  i: Pick<InquiryRow, "status" | "firstRepliedAt" | "createdAt">,
  now: Date
): boolean {
  return i.status === "NEW" && i.firstRepliedAt === null && now > replyDueAt(i.createdAt);
}

type RawRow = Awaited<ReturnType<typeof baseQuery>>[number];

function toRow(raw: RawRow, now: Date | null): InquiryRow {
  const { dbNow, smsConsentAt, smsOptedOutAt, ...rest } = raw;
  return {
    ...rest,
    customerCanText: smsConsentAt !== null && smsOptedOutAt === null,
    // The FK to region (whose id CHECK lists REGION_IDS) makes the column a RegionId.
    regionId: rest.regionId as RegionId | null,
    replyDueAt: replyDueAt(rest.createdAt),
    overdue: isReplyOverdue(rest, now ?? dbNow),
  };
}

export async function getInquiry(q: Queryable, id: string): Promise<InquiryRow | null> {
  // A malformed id (from a link) is "not found", not a Postgres error.
  if (!isUuid(id)) return null;
  const [raw] = await baseQuery(q).where(eq(inquiries.id, id)).limit(1);
  return raw ? toRow(raw, null) : null;
}

/** These inquiries, in the order asked. Unknown ids are left out. */
export async function listInquiriesByIds(q: Queryable, ids: string[], now: Date): Promise<InquiryRow[]> {
  const wanted = [...new Set(ids.filter(isUuid))];
  if (wanted.length === 0) return [];
  const raws = await baseQuery(q).where(inArray(inquiries.id, wanted));
  const byId = new Map(raws.map((r) => [r.id, toRow(r, now)]));
  return wanted.map((id) => byId.get(id)).filter((r): r is InquiryRow => r !== undefined);
}

/** `%text%` for ILIKE, with the user's own % and _ taken literally. */
function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * The leads a staff member sees (section 9): a broker only their own, an
 * admin all (no condition). Every lead list and report reads it.
 */
export function leadsInScope(scope: StaffScope): SQL | undefined {
  return scope.viewAll ? undefined : eq(inquiries.staffUserId, scope.userId);
}

/**
 * The WHERE of a lead list (over inquiry, joined to customer and a left-joined
 * boat): what the scope may see (leadsInScope), then the filters.
 */
export function leadListConditions(f: Omit<InquiryFilters, "page" | "pageSize">, scope: StaffScope): SQL[] {
  const where: (SQL | undefined)[] = [leadsInScope(scope)];
  if (f.status && f.status.length > 0) where.push(inArray(inquiries.status, f.status));
  if (f.staff === "me") where.push(eq(inquiries.staffUserId, scope.userId));
  else if (f.staff === "unassigned") where.push(isNull(inquiries.staffUserId));
  else if (f.staff) where.push(isUuid(f.staff) ? eq(inquiries.staffUserId, f.staff) : sql`false`);
  if (f.channel) where.push(eq(inquiries.channel, f.channel));
  const text = f.text?.trim();
  if (text) {
    const pattern = likeContains(text);
    const digits = text.replace(/\D/g, "");
    where.push(
      or(
        ilike(customers.name, pattern),
        ilike(customers.email, pattern),
        ilike(customers.relayEmail, pattern),
        ilike(inquiries.message, pattern),
        ilike(boats.name, pattern),
        digits.length >= 3
          ? sql`regexp_replace(coalesce(${customers.phone}, ''), '\\D', '', 'g') LIKE ${`%${digits}%`}`
          : undefined
      )
    );
  }
  return where.filter((w): w is SQL => w !== undefined);
}

/** A page of leads (search, the assistant), newest first; `page` starts at 1. */
export async function listInquiries(
  q: Queryable,
  f: InquiryFilters,
  scope: StaffScope,
  now: Date
): Promise<{ rows: InquiryRow[]; total: number }> {
  const condition = and(...leadListConditions(f, scope));
  const pageSize = Math.max(1, Math.min(f.pageSize, 200));
  const offset = (Math.max(1, f.page) - 1) * pageSize;

  const raws = await baseQuery(q)
    .where(condition)
    .orderBy(desc(inquiries.createdAt), desc(inquiries.id))
    .limit(pageSize)
    .offset(offset);
  const [{ total }] = await q
    .select({ total: count() })
    .from(inquiries)
    .innerJoin(customers, eq(customers.id, inquiries.customerId))
    .leftJoin(boats, eq(boats.id, inquiries.boatId))
    .where(condition);
  return { rows: raws.map((r) => toRow(r, now)), total };
}

/** NEW inquiries created in [createdFrom, createdTo) with no reply yet, for the reply-alerts job. */
export async function listInquiriesAwaitingReply(
  q: Queryable,
  createdFrom: Date,
  createdTo: Date
): Promise<InquiryRow[]> {
  const raws = await baseQuery(q)
    .where(
      and(
        eq(inquiries.status, "NEW"),
        isNull(inquiries.firstRepliedAt),
        gte(inquiries.createdAt, createdFrom),
        lt(inquiries.createdAt, createdTo)
      )
    )
    .orderBy(inquiries.createdAt);
  return raws.map((r) => toRow(r, null));
}

/** A user who can own inquiries and trips: an admin or a broker. Null when not staff. */
export async function findStaffMember(
  q: Queryable,
  userId: string
): Promise<{ userId: string; name: string; email: string } | null> {
  const [row] = await q
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      banned: users.banned,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row || row.banned) return null;
  const roles = parseRoles(row.role);
  if (!roles.includes("admin") && !roles.includes("broker")) return null;
  return { userId: row.id, name: row.name, email: row.email };
}
