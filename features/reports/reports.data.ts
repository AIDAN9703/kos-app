import "server-only";

import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { CalendarItem } from "@/features/trips/board.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { RegionId } from "@/shared/domain/values";
import { notImplemented } from "@/shared/lib/errors";
import type { AttentionItem, DeskNumbers } from "./queries/dashboard.reads";

/** raw: the region filter. */
export async function getDeskNumbers(_raw: unknown): Promise<DeskNumbers> {
  throw notImplemented("features/reports/reports.data.ts#getDeskNumbers");
}

export async function getRevenueTrend(_raw: unknown): Promise<
  {
    month: string;
    regionId: RegionId | null;
    bookedCents: number;
    revenueCents: number;
    trips: number;
  }[]
> {
  throw notImplemented("features/reports/reports.data.ts#getRevenueTrend");
}

export async function getNeedsAttention(): Promise<AttentionItem[]> {
  throw notImplemented("features/reports/reports.data.ts#getNeedsAttention");
}

export async function getUpcomingTrips(): Promise<CalendarItem[]> {
  throw notImplemented("features/reports/reports.data.ts#getUpcomingTrips");
}

export async function getRecentActivity(): Promise<TimelineItem[]> {
  throw notImplemented("features/reports/reports.data.ts#getRecentActivity");
}

export async function getFleetLeaders(): Promise<
  { boatId: string; boatName: string; trips: number; revenueCents: number }[]
> {
  throw notImplemented("features/reports/reports.data.ts#getFleetLeaders");
}

/** The nav bell: Needs attention, counted. */
export async function getNotifications(): Promise<{ total: number; items: AttentionItem[] }> {
  throw notImplemented("features/reports/reports.data.ts#getNotifications");
}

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
  throw notImplemented("features/reports/reports.data.ts#getOutstandingBalances");
}
