import "server-only";

import { cache } from "react";
import { z } from "zod";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import type { StaffScope } from "@/features/inquiries/inquiry.types";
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
  type AttentionItem,
  type DeskNumbers,
} from "./queries/dashboard.reads";

/**
 * The desk's doors (rules 6.8 and 15): headline numbers, the revenue trend, Needs attention (the
 * assistant's list), outstanding balances and the fleet's leaders. Company-wide figures and money
 * need every trip and the company's economics (trip:view-all + trip:view-economics), so they're
 * admins'. Needs attention works for any staff member: a broker gets their own trips and
 * inquiries plus the unassigned ones, without owner pay (section 9). Today's Needs you, Next 7
 * days and Recent money, and the bell, are in needs-you.data.ts and today.data.ts.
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

/** Owner pay is economics: brokers never see these lines (section 9). */
const ECONOMICS_FLAGS: readonly AttentionItem["flag"][] = [
  "OWNER_PAY_MISSING",
  "OWNER_PAY_DECISION",
];

async function assertCompanyFigures(): Promise<SessionUser> {
  return assertCan({ trip: ["view-all", "view-economics"] });
}

/** The signed-in admin or broker (trip:view; only staff hold it) and which rows they see. */
async function staffScope(): Promise<{ user: SessionUser; scope: StaffScope }> {
  const user = await assertCan({ trip: ["view"] });
  return { user, scope: { userId: user.id, viewAll: can(user, { trip: ["view-all"] }) } };
}

async function attentionFor(
  user: SessionUser,
  scope: StaffScope,
  now: Date
): Promise<AttentionItem[]> {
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

/** This sail month's boats by the KOS revenue they bring in (raw: `{ limit? }`, 5 by default). */
export async function getFleetLeaders(
  raw?: unknown
): Promise<{ boatId: string; boatName: string; trips: number; revenueCents: number }[]> {
  await assertCompanyFigures();
  const limit = parseOrThrow(limitInput(5, 50), raw);
  return fleetLeaders(db, new Date(), limit);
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
