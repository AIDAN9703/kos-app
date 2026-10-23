import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { attentionSeverity } from "@/features/admin/attention";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import {
  listRecentActivity,
  type TimelineItem,
} from "@/features/history/queries/events.reads";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
import type { CalendarItem } from "@/features/trips/board.types";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { LocalDate } from "@/shared/domain/local-time";
import { REGION_IDS, type RegionId } from "@/shared/domain/values";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { parseOrThrow } from "@/shared/lib/errors";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import {
  deskNumbers,
  fleetLeaders,
  needsAttention,
  outstandingBalances,
  revenueByMonth,
  upcomingDepartures,
  type AttentionItem,
  type DeskNumbers,
} from "./queries/dashboard.reads";

/**
 * The desk dashboard's doors (rules 6.8 and 15): headline numbers, the
 * revenue trend, Needs attention, departures, activity and the fleet's
 * leaders. Company-wide figures and money need every trip and the company's
 * economics (trip:view-all + trip:view-economics), so they're admins'.
 * Needs attention and the bell work for any staff member: a broker gets
 * their own trips and inquiries plus the unassigned ones, without owner pay
 * (section 9).
 */

/** The policy once per request: Needs attention reads it. */
const policy = cache(() => getPolicy(db));

const regionFilter = z
  .object({ regionId: z.enum(REGION_IDS).nullish() })
  .nullish()
  .transform((v) => v?.regionId ?? undefined);

const trendInput = z
  .object({
    months: z.number().int().min(1).max(36).optional(),
    regionId: z.enum(REGION_IDS).nullish(),
  })
  .nullish()
  .transform((v) => ({ months: v?.months ?? 12, regionId: v?.regionId ?? undefined }));

const limitInput = (fallback: number, max: number) =>
  z
    .object({ limit: z.number().int().min(1).max(max).optional() })
    .nullish()
    .transform((v) => v?.limit ?? fallback);

const daysInput = z
  .object({ days: z.number().int().min(1).max(90).optional() })
  .nullish()
  .transform((v) => v?.days ?? 7);

/** Owner pay is economics: brokers never see these lines (section 9). */
const ECONOMICS_FLAGS: readonly AttentionItem["flag"][] = ["OWNER_PAY_MISSING", "OWNER_PAY_DECISION"];

/** Guest money that moved: what the desk's Activity lists (the user asked for money only). */
const MONEY_EVENTS = new Set<string>([
  EVENT_TYPES.PAYMENT_RECEIVED,
  EVENT_TYPES.PAYMENT_CLEARING,
  EVENT_TYPES.PAYMENT_FAILED,
  EVENT_TYPES.PAYMENT_RECORDED,
  EVENT_TYPES.PAYMENT_CORRECTED,
  EVENT_TYPES.PAYMENT_ON_CLOSED_TRIP,
  EVENT_TYPES.REFUND_ISSUED,
  EVENT_TYPES.REFUND_FAILED,
  EVENT_TYPES.DISPUTE_OPENED,
  EVENT_TYPES.DISPUTE_UPDATED,
  EVENT_TYPES.DISPUTE_CLOSED,
]);

/**
 * How Activity finds its money lines among every other event: it reads the
 * newest ACTIVITY_SCAN events, then four times as many, and so on, until it
 * has enough money lines, there are no older events, ACTIVITY_SCAN_MAX were
 * read, or the oldest one read is ACTIVITY_DAYS old. (Filtering by type in
 * SQL needs a `types` filter on listRecentActivity: asked of its owner.)
 */
const ACTIVITY_SCAN = 400;
const ACTIVITY_SCAN_MAX = 6_400;
const ACTIVITY_DAYS = 90;

async function assertCompanyFigures(): Promise<SessionUser> {
  return assertCan({ trip: ["view-all", "view-economics"] });
}

/** The signed-in admin or broker (trip:view; only staff hold it) and which rows they see. */
async function staffScope(): Promise<{ user: SessionUser; scope: StaffScope }> {
  const user = await assertCan({ trip: ["view"] });
  return { user, scope: { userId: user.id, viewAll: can(user, { trip: ["view-all"] }) } };
}

async function attentionFor(user: SessionUser, scope: StaffScope, now: Date): Promise<AttentionItem[]> {
  const items = await needsAttention(db, scope, now, await policy());
  return can(user, { trip: ["view-economics"] })
    ? items
    : items.filter((i) => !ECONOMICS_FLAGS.includes(i.flag));
}

/** raw: the region filter, `{ regionId }` (none = every region). */
export async function getDeskNumbers(raw: unknown): Promise<DeskNumbers> {
  await assertCompanyFigures();
  const regionId = parseOrThrow(regionFilter, raw);
  return deskNumbers(db, new Date(), regionId);
}

/** raw: `{ months?, regionId? }`, 12 months by default, oldest first. */
export async function getRevenueTrend(raw: unknown): Promise<
  {
    month: string;
    regionId: RegionId | null;
    bookedCents: number;
    revenueCents: number;
    trips: number;
  }[]
> {
  await assertCompanyFigures();
  const input = parseOrThrow(trendInput, raw);
  return revenueByMonth(db, input.months, new Date(), input.regionId);
}

/** Everything that needs a person, soonest first, for whoever is asking (see the header). */
export async function getNeedsAttention(): Promise<AttentionItem[]> {
  const { user, scope } = await staffScope();
  return attentionFor(user, scope, new Date());
}

/**
 * Booked boats out now or leaving soon (raw: `{ days? }`, 7 by default),
 * soonest first. Every trip's guest is on it, so it's admins'.
 */
export async function getUpcomingTrips(raw?: unknown): Promise<CalendarItem[]> {
  await assertCan({ trip: ["view-all"] });
  const days = parseOrThrow(daysInput, raw);
  return upcomingDepartures(db, new Date(), days);
}

/**
 * Money that moved across the business, newest first (raw: `{ limit? }`, 60
 * by default): payments, refunds, failed charges and disputes. Hidden
 * Instant Book trips are left out by the read.
 */
export async function getRecentActivity(raw?: unknown): Promise<TimelineItem[]> {
  await assertCompanyFigures();
  const limit = parseOrThrow(limitInput(60, 200), raw);
  const since = Date.now() - ACTIVITY_DAYS * 86_400_000;
  for (let scan = ACTIVITY_SCAN; ; scan *= 4) {
    const events = await listRecentActivity(db, scan);
    const money = events.filter((e) => MONEY_EVENTS.has(e.type));
    const oldest = events[events.length - 1];
    const done =
      money.length >= limit ||
      events.length < scan ||
      scan >= ACTIVITY_SCAN_MAX ||
      (oldest !== undefined && oldest.at.getTime() < since);
    if (done) return money.slice(0, limit);
  }
}

/** This sail month's boats by the KOS revenue they bring in (raw: `{ limit? }`, 5 by default). */
export async function getFleetLeaders(raw?: unknown): Promise<
  { boatId: string; boatName: string; trips: number; revenueCents: number }[]
> {
  await assertCompanyFigures();
  const limit = parseOrThrow(limitInput(5, 50), raw);
  return fleetLeaders(db, new Date(), limit);
}

/** Lines the bell lists; the badge counts all of them. */
const BELL_ITEMS = 12;

/**
 * The nav bell: Needs attention, counted. `urgent` counts the lines that
 * are due now (attentionSeverity 3), for the badge's red; `items` are the
 * most urgent few, then the soonest.
 */
export async function getNotifications(): Promise<{ total: number; urgent: number; items: AttentionItem[] }> {
  const { user, scope } = await staffScope();
  const now = new Date();
  const items = await attentionFor(user, scope, now);
  const ranked = items
    .map((item, index) => ({ item, index, severity: attentionSeverity(item, now) }))
    .sort((a, b) => b.severity - a.severity || a.index - b.index);
  return {
    total: items.length,
    urgent: ranked.filter((r) => r.severity === 3).length,
    items: ranked.slice(0, BELL_ITEMS).map((r) => r.item),
  };
}

/** Booked trips that still owe money, overdue first, then by due date. */
export async function getOutstandingBalances(): Promise<
  {
    tripId: string;
    tripRef: string;
    customerName: string;
    balanceCents: number;
    dueDate: LocalDate | null;
    overdue: boolean;
  }[]
> {
  await assertCan({ trip: ["view-all"] });
  return outstandingBalances(db, new Date());
}
