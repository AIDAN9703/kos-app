/**
 * Shapes the admin desk's hero shows, from features/reports/reports.data.ts.
 * Today's Needs you, Next 7 days and Recent money are in
 * features/reports/today.types.ts. Client-safe: types only.
 */

import type { DeskNumbers } from "@/features/reports/queries/dashboard.reads";

export type { DeskNumbers };

/** One month of the hero's sparkline: every region on the desk together. */
export interface TrendMonth {
  /** "YYYY-MM". */
  month: string;
  bookedCents: number;
  kosKeepsCents: number;
  trips: number;
}
