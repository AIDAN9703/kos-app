import {
  and,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Queryable } from "@/database/client";
import {
  boats,
  customers,
  inquiries,
  messages,
  ownerAccounts,
  stripeEvents,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { replyDueAt } from "@/features/inquiries/domain/inquiry-status";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import type { AttentionFlag } from "@/features/trips/domain/attention";
import { latestJobRuns } from "@/features/jobs/queries/job-runs.reads";
import { zelleToSendCents } from "@/features/owner-payouts/domain/zelle";
import { failedOwnerPayouts, unsettledLines } from "@/features/owner-payouts/queries/payouts.reads";
import { ownerDateTakenAtSql, tripTimezoneSql } from "@/features/trips/queries/trip-sql";
import { OPEN_STAGES } from "@/shared/domain/values";
import { RULES, type Policy } from "@/shared/domain/policy";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { LocalDate } from "@/shared/domain/local-time";
import {
  failedJobFacts,
  lateJobFacts,
  type Assignee,
  type FailedJobFacts,
  type LateJobFacts,
  type FailedMessageFacts,
  type FailedStripeEventFacts,
  type GuestContact,
  type LeadFacts,
  type NeedsYouFacts,
  type RequestFacts,
  type TripBoatGapFacts,
  type TripFlagFacts,
  type ZelleDueFacts,
} from "../domain/needs-you";
import { flaggedTrips, insuranceExpiring } from "./dashboard.reads";

/**
 * The facts behind Needs you (PORTALS 9.1), for Today and the bell. Each
 * read finds one kind of job; domain/needs-you.ts turns them into rows.
 * Nothing here checks access: the door passes the scope, and says whether
 * the viewer sees the company's money and the system's health.
 * - Trips in scope: a broker's own and the unassigned ones (section 9).
 * - Admin-only parts (`admin`): owner pay to send by hand, failed payouts,
 *   insurance, what failed (messages, Stripe events, job runs), and owners'
 *   phones for the Call button. A broker never gets an owner's contact.
 */

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** What failed stays a job this long, then drops off. */
const SYSTEM_LOOKBACK_DAYS = 7;
/** At most this many failed messages are listed. */
const MESSAGE_ROWS = 50;
/** Owner pay is economics: brokers never see these flags (section 9). */
const ECONOMICS_FLAGS: ReadonlySet<AttentionFlag> = new Set([
  "OWNER_PAY_MISSING",
  "OWNER_PAY_DECISION",
]);

const staff = alias(users, "staff");

/** The staff member's name as the board shows it. */
function assigneeOf(r: {
  staffUserId: string | null;
  staffName: string | null;
  staffEmail: string | null;
}): Assignee | null {
  if (!r.staffUserId) return null;
  return { userId: r.staffUserId, name: r.staffName?.trim() || r.staffEmail || "Staff" };
}

/** A broker's trips: their own and the unassigned ones. An admin's: all. */
function tripScope(scope: StaffScope): SQL | undefined {
  if (scope.viewAll) return undefined;
  return or(eq(trips.staffUserId, scope.userId), isNull(trips.staffUserId));
}

/** Trips with board flags (owner pay flags only with `economics`), and how to reach the guest on a quote that's ending or a balance that's overdue. */
async function tripFlags(
  q: Queryable,
  scope: StaffScope,
  now: Date,
  policy: Policy,
  economics: boolean
): Promise<TripFlagFacts[]> {
  const flagged = await flaggedTrips(q, scope, now, policy, economics);
  const nudgeable = flagged
    .filter((f) => f.row.attention.includes("HOLD_EXPIRING") || f.row.attention.includes("BALANCE_OVERDUE"))
    .map((f) => f.row.tripId);
  const contacts = new Map<string, GuestContact>();
  if (nudgeable.length > 0) {
    const rows = await q
      .select({
        tripId: trips.id,
        email: customers.email,
        phone: customers.phone,
        smsConsentAt: customers.smsConsentAt,
        smsOptedOutAt: customers.smsOptedOutAt,
      })
      .from(trips)
      .innerJoin(customers, eq(customers.id, trips.customerId))
      .where(inArray(trips.id, nudgeable));
    for (const r of rows) {
      contacts.set(r.tripId, {
        email: r.email,
        phone: r.phone,
        canText: Boolean(r.phone) && r.smsConsentAt !== null && r.smsOptedOutAt === null,
      });
    }
  }
  return flagged.map(({ row, ownerPaySuggestion }) => {
    const starts = row.boats.map((b) => b.startsAt.getTime());
    return {
      tripId: row.tripId,
      tripRef: row.tripRef,
      customerName: row.customerName,
      timezone: row.timezone,
      flags: economics ? row.attention : row.attention.filter((f) => !ECONOMICS_FLAGS.has(f)),
      firstStartAt: starts.length > 0 ? new Date(Math.min(...starts)) : null,
      holdExpiresAt: row.holdExpiresAt,
      dueDate: row.dueDate,
      balanceCents: row.balanceCents,
      updatedAt: row.updatedAt,
      assignee: row.staffUserId
        ? { userId: row.staffUserId, name: row.staffName?.trim() || "Staff" }
        : null,
      ownerPaySuggestion,
      contact: contacts.get(row.tripId) ?? null,
    };
  });
}

/** New leads nobody has replied to (rule 5.3). */
async function leadsToAnswer(q: Queryable, scope: StaffScope): Promise<LeadFacts[]> {
  const rows = await q
    .select({
      id: inquiries.id,
      createdAt: inquiries.createdAt,
      customerName: customers.name,
      guestCount: inquiries.guestCount,
      preferredDate: inquiries.preferredDate,
      destination: inquiries.destination,
      staffUserId: inquiries.staffUserId,
      staffName: staff.name,
      staffEmail: staff.email,
    })
    .from(inquiries)
    .innerJoin(customers, eq(customers.id, inquiries.customerId))
    .leftJoin(staff, eq(staff.id, inquiries.staffUserId))
    .where(
      and(
        eq(inquiries.status, "NEW"),
        isNull(inquiries.firstRepliedAt),
        scope.viewAll
          ? undefined
          : or(eq(inquiries.staffUserId, scope.userId), isNull(inquiries.staffUserId))
      )
    );
  return rows.map((r) => ({
    inquiryId: r.id,
    customerName: r.customerName,
    createdAt: r.createdAt,
    replyDueAt: replyDueAt(r.createdAt),
    guestCount: r.guestCount,
    preferredDate: (r.preferredDate as LocalDate | null) ?? null,
    destination: r.destination,
    assignee: assigneeOf(r),
  }));
}

/** Guests' requests to book, still Requested: the same reply promise. */
async function requestsToAnswer(q: Queryable, scope: StaffScope): Promise<RequestFacts[]> {
  const rows = await q
    .select({
      id: trips.id,
      number: trips.number,
      createdAt: trips.createdAt,
      customerName: customers.name,
      timezone: tripTimezoneSql,
      boatName: sql<string | null>`(select b.name from trip_boat tb join boat b on b.id = tb.boat_id
        where tb.trip_id = "trip"."id" and tb.removed_at is null
        order by tb.sort_order, tb.starts_at limit 1)`,
      startsAt: sql`(select min(tb.starts_at) from trip_boat tb
        where tb.trip_id = "trip"."id" and tb.removed_at is null)`.mapWith(tripBoats.startsAt),
      staffUserId: trips.staffUserId,
      staffName: staff.name,
      staffEmail: staff.email,
    })
    .from(trips)
    .innerJoin(customers, eq(customers.id, trips.customerId))
    .leftJoin(staff, eq(staff.id, trips.staffUserId))
    .where(
      and(
        eq(trips.stage, "REQUESTED"),
        eq(trips.bookedVia, "REQUEST"),
        eq(trips.hiddenUntilPaid, false),
        tripScope(scope)
      )
    );
  return rows.map((r) => ({
    tripId: r.id,
    tripRef: formatTripRef(r.number),
    customerName: r.customerName,
    createdAt: r.createdAt,
    replyDueAt: replyDueAt(r.createdAt),
    boatName: r.boatName,
    startsAt: (r.startsAt as Date | null) ?? null,
    timezone: r.timezone,
    assignee: assigneeOf(r),
  }));
}

/**
 * Boats on upcoming open trips still missing the owner's OK or a captain,
 * with where the owner's answer stands (ownerJob: a Requested trip's ask, no
 * answer, a no). The owner's phone only with `ownerContact` (admins).
 */
async function tripBoatGaps(
  q: Queryable,
  scope: StaffScope,
  now: Date,
  ownerContact: boolean
): Promise<TripBoatGapFacts[]> {
  const rows = await q
    .select({
      tripId: trips.id,
      number: trips.number,
      stage: trips.stage,
      timezone: tripTimezoneSql,
      tripBoatId: tripBoats.id,
      startsAt: tripBoats.startsAt,
      ownerConfirmedAt: tripBoats.ownerConfirmedAt,
      captainUserId: tripBoats.captainUserId,
      boatName: boats.name,
      ownerApproval: boats.ownerApproval,
      askedAt: tripBoats.ownerAskedAt,
      dueAt: tripBoats.ownerAnswerDueAt,
      declinedAt: tripBoats.ownerDeclinedAt,
      declineReason: tripBoats.ownerDeclineReason,
      dateTakenAt: ownerDateTakenAtSql,
      ownerAccountId: ownerAccounts.id,
      ownerName: ownerAccounts.name,
      ownerIsHouse: ownerAccounts.isHouse,
      ownerPhone: ownerContact ? ownerAccounts.contactPhone : sql<string | null>`null`,
      staffUserId: trips.staffUserId,
      staffName: staff.name,
      staffEmail: staff.email,
    })
    .from(trips)
    .innerJoin(tripBoats, eq(tripBoats.tripId, trips.id))
    .innerJoin(boats, eq(boats.id, tripBoats.boatId))
    .innerJoin(ownerAccounts, eq(ownerAccounts.id, tripBoats.ownerAccountId))
    .leftJoin(staff, eq(staff.id, trips.staffUserId))
    .where(
      and(
        inArray(trips.stage, [...OPEN_STAGES]),
        eq(trips.hiddenUntilPaid, false),
        isNull(tripBoats.removedAt),
        gt(tripBoats.startsAt, now),
        or(isNull(tripBoats.ownerConfirmedAt), isNull(tripBoats.captainUserId)),
        tripScope(scope)
      )
    );
  return rows.map((r) => ({
    tripId: r.tripId,
    tripRef: formatTripRef(r.number),
    tripBoatId: r.tripBoatId,
    stage: r.stage,
    boatName: r.boatName,
    startsAt: r.startsAt,
    timezone: r.timezone,
    owner: {
      accountId: r.ownerAccountId,
      name: r.ownerName,
      isHouse: r.ownerIsHouse,
      phone: r.ownerPhone,
    },
    ownerOk: r.ownerConfirmedAt !== null,
    hasCaptain: r.captainUserId !== null,
    assignee: assigneeOf(r),
    ownerApproval: r.ownerApproval,
    askedAt: r.askedAt,
    dueAt: r.dueAt,
    declinedAt: r.declinedAt,
    declineReason: r.declineReason,
    dateTakenAt: r.dateTakenAt,
  }));
}

/** Owner pay to send by hand (zelleToSendCents, the same rule as Money's Send by Zelle). */
async function zelleDue(q: Queryable, now: Date): Promise<ZelleDueFacts[]> {
  const lines = (await unsettledLines(q, { endedBy: now }, now)).filter(
    (l) => zelleToSendCents(l) > 0
  );
  if (lines.length === 0) return [];
  const owners = await q
    .select({ id: ownerAccounts.id, name: ownerAccounts.name, zelle: ownerAccounts.zelleContact })
    .from(ownerAccounts)
    .where(inArray(ownerAccounts.id, [...new Set(lines.map((l) => l.ownerAccountId))]));
  const byId = new Map(owners.map((o) => [o.id, o]));
  return lines.flatMap((l) => {
    const o = byId.get(l.ownerAccountId);
    if (!o) return [];
    return [
      {
        tripId: l.tripId,
        tripRef: l.tripRef,
        tripBoatId: l.tripBoatId,
        boatName: l.boatName,
        endsAt: l.endsAt,
        timezone: l.timezone,
        amountCents: zelleToSendCents(l),
        owner: { accountId: o.id, name: o.name, zelleContact: o.zelle },
      },
    ];
  });
}

/**
 * Messages that won't be retried: FAILED after the retry limit, or older
 * than the retry window (rule 14.4), failed in the last week. Only those
 * about a trip, lead, owner or guest: a team alert or a staff sign-in email
 * has nothing to open (domain/needs-you.ts messageRow).
 */
async function failedMessages(q: Queryable, now: Date): Promise<FailedMessageFacts[]> {
  const rows = await q
    .select({
      id: messages.id,
      channel: messages.channel,
      toAddress: messages.toAddress,
      template: messages.template,
      subject: messages.subject,
      updatedAt: messages.updatedAt,
      tripId: messages.tripId,
      number: trips.number,
      inquiryId: messages.inquiryId,
      ownerAccountId: messages.ownerAccountId,
      customerId: messages.customerId,
      customerName: customers.name,
      ownerName: ownerAccounts.name,
    })
    .from(messages)
    .leftJoin(trips, eq(trips.id, messages.tripId))
    .leftJoin(customers, eq(customers.id, messages.customerId))
    .leftJoin(ownerAccounts, eq(ownerAccounts.id, messages.ownerAccountId))
    .where(
      and(
        eq(messages.status, "FAILED"),
        gte(messages.updatedAt, new Date(now.getTime() - SYSTEM_LOOKBACK_DAYS * DAY_MS)),
        or(
          isNotNull(messages.tripId),
          isNotNull(messages.inquiryId),
          isNotNull(messages.ownerAccountId),
          isNotNull(messages.customerId)
        ),
        or(
          gte(messages.attempts, RULES.messageRetryLimit),
          lt(messages.createdAt, new Date(now.getTime() - RULES.alertLookbackHours * HOUR_MS))
        )
      )
    )
    .orderBy(desc(messages.updatedAt))
    .limit(MESSAGE_ROWS);
  return rows.map((r) => ({
    messageId: r.id,
    channel: r.channel === "SMS" ? "SMS" : "EMAIL",
    toName: r.customerName ?? r.ownerName ?? r.toAddress,
    template: r.template,
    subject: r.subject,
    at: r.updatedAt,
    tripId: r.tripId,
    tripRef: r.number !== null ? formatTripRef(r.number) : null,
    inquiryId: r.inquiryId,
    ownerAccountId: r.ownerAccountId,
    customerId: r.customerId,
  }));
}

/** Stripe events whose last delivery failed and that haven't gone through since, from the last week. */
async function failingStripeEvents(q: Queryable, now: Date): Promise<FailedStripeEventFacts[]> {
  const rows = await q
    .select({
      id: stripeEvents.id,
      type: stripeEvents.type,
      livemode: stripeEvents.livemode,
      attempts: stripeEvents.attempts,
      receivedAt: stripeEvents.receivedAt,
    })
    .from(stripeEvents)
    .where(
      and(
        isNull(stripeEvents.processedAt),
        isNotNull(stripeEvents.lastError),
        gte(stripeEvents.receivedAt, new Date(now.getTime() - SYSTEM_LOOKBACK_DAYS * DAY_MS))
      )
    )
    .orderBy(desc(stripeEvents.receivedAt));
  return rows.map((r) => ({
    eventId: r.id,
    type: r.type,
    livemode: r.livemode,
    attempts: r.attempts,
    receivedAt: r.receivedAt,
  }));
}

/**
 * Each job's latest run (latestJobRuns, as Settings > Automations reads it:
 * a skipped run is passed over), when it finished and failed in the last week.
 */
export async function failedJobRuns(q: Queryable, now: Date): Promise<FailedJobFacts[]> {
  return failedJobFacts(await latestJobRuns(q), new Date(now.getTime() - SYSTEM_LOOKBACK_DAYS * DAY_MS));
}

/**
 * What the jobs' latest runs say (one read of latestJobRuns): those that
 * failed in the last week, and, where the schedule runs them (`scheduled`),
 * those with no run in twice their interval.
 */
export async function jobHealth(
  q: Queryable,
  now: Date,
  scheduled: boolean
): Promise<{ failed: FailedJobFacts[]; late: LateJobFacts[] }> {
  const latest = await latestJobRuns(q);
  return {
    failed: failedJobFacts(latest, new Date(now.getTime() - SYSTEM_LOOKBACK_DAYS * DAY_MS)),
    late: scheduled ? lateJobFacts(latest, now) : [],
  };
}

/**
 * Everything Needs you is built from, for one viewer's scope. `economics`:
 * they see owner pay (the suggestion on an owner pay decision). `admin`:
 * they see the payouts to send, what failed and owners' phones. One query at a time: q may
 * be a transaction (ARCHITECTURE 2, rule 3).
 */
export async function needsYouFacts(
  q: Queryable,
  scope: StaffScope,
  now: Date,
  policy: Policy,
  o: { economics: boolean; admin: boolean; cronsScheduled?: boolean }
): Promise<NeedsYouFacts> {
  const facts: NeedsYouFacts = {
    trips: await tripFlags(q, scope, now, policy, o.economics),
    leads: await leadsToAnswer(q, scope),
    requests: await requestsToAnswer(q, scope),
    gaps: await tripBoatGaps(q, scope, now, o.admin),
    zelle: [],
    payoutsFailed: [],
    insurance: [],
    messages: [],
    stripeEvents: [],
    jobs: [],
    lateJobs: [],
  };
  if (!o.admin) return facts;
  facts.zelle = await zelleDue(q, now);
  facts.payoutsFailed = (await failedOwnerPayouts(q, now)).map((p) => ({
    ownerAccountId: p.ownerAccountId,
    ownerName: p.ownerName,
    tripId: p.tripId,
    tripRef: formatTripRef(p.number),
    boatName: p.boatName,
    reason: p.failureReason,
    at: p.at,
  }));
  facts.insurance = await insuranceExpiring(q, now);
  facts.messages = await failedMessages(q, now);
  facts.stripeEvents = await failingStripeEvents(q, now);
  const health = await jobHealth(q, now, o.cronsScheduled ?? false);
  facts.jobs = health.failed;
  facts.lateJobs = health.late;
  return facts;
}
