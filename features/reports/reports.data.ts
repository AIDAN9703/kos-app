import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { REGION_IDS, type RegionId } from "@/shared/domain/values";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { parseOrThrow } from "@/shared/lib/errors";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import {
  deskNumbers,
  fleetLeaders,
  monthlyFigures,
  type DeskNumbers,
} from "./queries/dashboard.reads";

/**
 * The desk's doors (rules 6.8 and 15): headline numbers, the monthly trend and the fleet's
 * leaders. Company-wide figures need every trip and the company's economics (trip:view-all +
 * trip:view-economics), so they're admins'. Today's Needs you, Next 7 days and Recent money, and
 * the bell, are in needs-you.data.ts and today.data.ts.
 */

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

async function assertCompanyFigures(): Promise<SessionUser> {
  return assertCan({ trip: ["view-all", "view-economics"] });
}

/** raw: the region filter, `{ regionId }` (none = every region). */
export async function getDeskNumbers(raw: unknown): Promise<DeskNumbers> {
  await assertCompanyFigures();
  const regionId = parseOrThrow(regionFilter, raw);
  return deskNumbers(db, new Date(), regionId);
}

/** raw: `{ months?, regionId? }`, 12 months by default, oldest first. */
export async function getMonthlyTrend(raw: unknown): Promise<
  {
    month: string;
    regionId: RegionId | null;
    bookedCents: number;
    kosKeepsCents: number;
    trips: number;
  }[]
> {
  await assertCompanyFigures();
  const input = parseOrThrow(trendInput, raw);
  return monthlyFigures(db, input.months, new Date(), input.regionId);
}

/** This sail month's boats by what KOS keeps from them (raw: `{ limit? }`, 5 by default). */
export async function getFleetLeaders(
  raw?: unknown
): Promise<{ boatId: string; boatName: string; trips: number; kosKeepsCents: number }[]> {
  await assertCompanyFigures();
  const limit = parseOrThrow(limitInput(5, 50), raw);
  return fleetLeaders(db, new Date(), limit);
}
