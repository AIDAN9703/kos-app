/**
 * What the admin dashboard shows (PORTALS 9.1), from dashboard.data.ts.
 * Client-safe: types only.
 */

import type { BrokerRowVM, HeldNowVM, SourceShares } from "@/features/money/money.types";
import type { LocalDate } from "@/shared/domain/local-time";
import type { PeriodPick } from "@/shared/domain/period";
import type { RegionId } from "@/shared/domain/values";
import type { DashboardTotals, DayCount, PaymentsSplit, SeriesSlot } from "./domain/dashboard";
import type { DepartureDay } from "./domain/today";

export type { SourceShares } from "@/features/money/money.types";
export type { DashboardTotals, DayCount, PaymentsSplit, SeriesSlot } from "./domain/dashboard";
export type { DepartureDay, ReadinessChip } from "./domain/today";

/** Every period-scoped block says which period and region it is for, as the link picked it. */
interface PeriodScoped {
  period: PeriodPick;
  regionId: RegionId | null;
}

/** The header row's: the picked period and region, and the regions (only when more than one is active). */
export interface DashboardPeriodVM extends PeriodScoped {
  regions: { id: RegionId; name: string }[];
}

/** Totals, the chart and the guests' payments for the trips sailing in the period. */
export interface PerformanceVM extends PeriodScoped {
  /** Only when more than one region is active. */
  regions: { id: RegionId; name: string }[];
  /** Trips whose figures are being worked out again (figuresBehind): in no total yet, or as they were. */
  behind: number;
  totals: DashboardTotals;
  /** Oldest first, every slot present. */
  series: SeriesSlot[];
  payments: PaymentsSplit;
  /** KOS net plus other income less overhead: null without company:view, or with a region picked. */
  companyTakeCents: number | null;
}

/** Trips booked in the period (by when they were booked), by source. */
export interface SourcesVM extends PeriodScoped {
  sources: SourceShares;
}

/** Commission by broker: earned on the trips sailing in the period, paid in it. Most earned first. */
export interface BrokersVM extends PeriodScoped {
  rows: BrokerRowVM[];
}

/** Booked boats leaving over the next `span` days. */
export interface UpcomingVM {
  span: number;
  /** Trips leaving across them (a trip with two boats counts once). */
  trips: number;
  /** Only the days with departures, soonest first. */
  days: DepartureDay[];
  /** The team's today, which the list calls "Today". */
  today: LocalDate;
  /** Every day of the span, zeros included, for the strip (widened to any listed day outside it). */
  perDay: DayCount[];
  /** "Fri 6:00 PM": the next boat to leave, null when none does. */
  nextDeparture: string | null;
}

/** Guest money as it stands now, every region's. */
export type CashVM = HeldNowVM;
