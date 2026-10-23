/**
 * Shapes the admin desk shows, from features/reports/reports.data.ts (the
 * desk's doors) and features/trips/calendar.data.ts. Client-safe: types only.
 */

import type { TimelineItem } from "@/features/history/queries/events.reads";
import type { AttentionItem, DeskNumbers } from "@/features/reports/queries/dashboard.reads";

export type { AttentionItem, DeskNumbers, TimelineItem };

/** The top bar's bell: how much needs a person, how much of it is due now, and the most urgent lines. */
export interface Notifications {
  total: number;
  urgent: number;
  items: AttentionItem[];
}

/** One month of the hero's sparkline: every region on the desk (or the filtered one) together. */
export interface TrendMonth {
  /** "YYYY-MM". */
  month: string;
  bookedCents: number;
  revenueCents: number;
  trips: number;
}
