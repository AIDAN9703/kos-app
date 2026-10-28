import { and, desc, eq, inArray, isNotNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Queryable } from "@/database/client";
import { inquiries, trips } from "@/database/schema";
import type { StaleLeadFacts } from "@/features/inquiries/domain/stale-lead";
import { DEFAULT_TIMEZONE } from "@/features/trips/queries/trip-sql";
import type { LocalDate } from "@/shared/domain/local-time";

/**
 * Reads for the leads' automation (PORTALS 10.1 rows 2 and 5): how long a
 * lead has been quiet, and who last worked a guest.
 */

/** The newest of the lead's own changes, its events and its messages. Selects from `inquiry`. */
const lastActivitySql: SQL<Date> = sql<Date>`greatest(
  "inquiry"."updated_at",
  coalesce((select max(e.created_at) from event e where e.inquiry_id = "inquiry"."id"), "inquiry"."created_at"),
  coalesce((select max(m.created_at) from message m where m.inquiry_id = "inquiry"."id"), "inquiry"."created_at")
)`.mapWith((v: string | Date) => (v instanceof Date ? v : new Date(v)));

/** The lead's zone: its region's, else the team's. Selects from `inquiry`. */
const leadTimezoneSql: SQL<string> = sql<string>`coalesce(
  (select r.timezone from region r where r.id = "inquiry"."region_id"),
  ${DEFAULT_TIMEZONE})`;

export interface LeadActivity extends StaleLeadFacts {
  inquiryId: string;
}

const activityColumns = {
  inquiryId: inquiries.id,
  status: inquiries.status,
  lastActivityAt: lastActivitySql,
  preferredDate: inquiries.preferredDate,
  dateFlexible: inquiries.dateFlexible,
  timezone: leadTimezoneSql,
};

function toActivity(r: {
  inquiryId: string;
  status: LeadActivity["status"];
  lastActivityAt: Date;
  preferredDate: string | null;
  dateFlexible: boolean | null;
  timezone: string;
}): LeadActivity {
  return { ...r, preferredDate: r.preferredDate as LocalDate | null, dateFlexible: r.dateFlexible === true };
}

/**
 * New and Replied leads that may be stale (staleLeadWhy decides): quiet since
 * before `quietSince`, or with a fixed date before `today` (the team's day; a
 * lead in another zone is checked again in its own). Oldest first.
 */
export async function staleLeadCandidates(
  q: Queryable,
  o: { quietSince: Date; today: LocalDate }
): Promise<LeadActivity[]> {
  const rows = await q
    .select(activityColumns)
    .from(inquiries)
    .where(
      and(
        inArray(inquiries.status, ["NEW", "REPLIED"]),
        or(
          sql`${lastActivitySql} < ${o.quietSince.toISOString()}::timestamptz`,
          and(
            isNotNull(inquiries.preferredDate),
            sql`${inquiries.dateFlexible} IS NOT TRUE`,
            sql`${inquiries.preferredDate} < ${o.today}::date`
          )
        )
      )
    )
    .orderBy(inquiries.createdAt, inquiries.id);
  return rows.map(toActivity);
}

/** One lead's activity, as staleLeadCandidates reads it (re-checked under the lock). */
export async function getLeadActivity(q: Queryable, inquiryId: string): Promise<LeadActivity | null> {
  const [row] = await q.select(activityColumns).from(inquiries).where(eq(inquiries.id, inquiryId)).limit(1);
  return row ? toActivity(row) : null;
}

/**
 * Who last worked this guest (PORTALS 10.1 row 2): the assigned person of
 * their most recently changed trip or lead, other than `exceptInquiryId`.
 * Null when nobody has. Whether they're still staff is the caller's check.
 */
export async function lastStaffOfCustomer(
  q: Queryable,
  customerId: string,
  exceptInquiryId: string
): Promise<string | null> {
  const [trip] = await q
    .select({ staffUserId: trips.staffUserId, at: trips.updatedAt })
    .from(trips)
    .where(and(eq(trips.customerId, customerId), isNotNull(trips.staffUserId)))
    .orderBy(desc(trips.updatedAt))
    .limit(1);
  const [lead] = await q
    .select({ staffUserId: inquiries.staffUserId, at: inquiries.updatedAt })
    .from(inquiries)
    .where(
      and(
        eq(inquiries.customerId, customerId),
        isNotNull(inquiries.staffUserId),
        ne(inquiries.id, exceptInquiryId)
      )
    )
    .orderBy(desc(inquiries.updatedAt))
    .limit(1);
  const newest = [trip, lead]
    .filter((r): r is { staffUserId: string; at: Date } => Boolean(r?.staffUserId))
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  return newest?.staffUserId ?? null;
}
