import type {
  DashboardTotals,
  PaymentsSplit,
  SeriesSlot,
  SourceCounts,
  SourceShares,
} from "@/features/reports/dashboard.types";
import { BOOKING_SOURCE_LABELS } from "@/features/trips/trip-presentation";
import { BOOKING_SOURCES, type BookingSource } from "@/shared/domain/values";
import { ratioPercent } from "@/shared/money/cents";
import { formatCentsAsWholeDollars, formatCentsCompact } from "@/shared/lib/utils/money-utils";

/**
 * The dashboard charts' pure parts (PORTALS 9.1): the four metrics, axis
 * and tick words, the donut's slices and the payments bar. Client-safe.
 */

// ── Performance ─────────────────────────────────────────────────────────────

export type MetricKey = "gmv" | "expenses" | "revenue" | "trips";

/** A figure the chart can draw, over bars of type S (Performance's by default). */
export interface Metric<S = SeriesSlot> {
  key: MetricKey;
  label: string;
  money: boolean;
  /** A bar's value. */
  of: (slot: S) => number;
  /** The period's total. */
  total: (totals: DashboardTotals) => number;
}

/** Trips: the one figure with no money, so the money-free Trips chart draws it too (TripSlot bars). */
export const TRIPS_METRIC: Metric<Pick<SeriesSlot, "trips">> = {
  key: "trips",
  label: "Trips",
  money: false,
  of: (s) => s.trips,
  total: (t) => t.trips,
};

export const METRICS: readonly Metric[] = [
  { key: "gmv", label: "GMV", money: true, of: (s) => s.gmvCents, total: (t) => t.gmvCents },
  {
    key: "expenses",
    label: "Expenses",
    money: true,
    of: (s) => s.expensesCents,
    total: (t) => t.expensesCents,
  },
  {
    key: "revenue",
    label: "Revenue",
    money: true,
    of: (s) => s.revenueCents,
    total: (t) => t.revenueCents,
  },
  TRIPS_METRIC,
];

/** A figure in words: whole dollars ("$412,300"), compact only past a million ("$1.65M"). */
export function metricWords(metric: Pick<Metric, "money">, value: number): string {
  if (!metric.money) return value.toLocaleString("en-US");
  return Math.abs(value) >= 100_000_000
    ? formatCentsCompact(value)
    : formatCentsAsWholeDollars(value);
}

/**
 * The y axis's tick words: one style per axis, so money is in full while
 * the axis stays under $10,000 and compact ("$12K") once it reaches it.
 */
export function axisTick(
  metric: Pick<Metric, "money">,
  axisMax: number
): (value: number) => string {
  if (!metric.money) return (v) => v.toLocaleString("en-US");
  return Math.abs(axisMax) >= 1_000_000 ? formatCentsCompact : formatCentsAsWholeDollars;
}

/**
 * A bar's word under the axis: "Nov", with the year on January and on the
 * first bar ("Jan '26"); a year is itself.
 */
export function slotTick(slot: Pick<SeriesSlot, "key" | "shortLabel">, index: number): string {
  if (slot.key.length !== 7) return slot.shortLabel;
  const withYear = index === 0 || slot.key.endsWith("-01");
  return withYear ? `${slot.shortLabel} '${slot.key.slice(2, 4)}` : slot.shortLabel;
}

/** Under this many bars every label fits; past it, a narrow chart shows every other one. */
export const THIN_TICKS_FROM = 7;

// ── Guests' payments ────────────────────────────────────────────────────────

export interface PaymentPart {
  key: "paid" | "ahead" | "sailed";
  label: string;
  cents: number;
  /** Of the bar, 0 to 1. */
  share: number;
}

/**
 * The thin bar under Luke's month block: paid, then what trips ahead owe,
 * then what sailed trips owe. A part at zero draws nothing; a negative
 * (a refund past what was paid) counts as zero.
 */
export function paymentParts(p: PaymentsSplit): PaymentPart[] {
  const parts = [
    { key: "paid" as const, label: "Paid", cents: Math.max(0, p.paidCents) },
    { key: "ahead" as const, label: "Due on trips ahead", cents: Math.max(0, p.aheadBalanceCents) },
    {
      key: "sailed" as const,
      label: "Owed on sailed trips",
      cents: Math.max(0, p.sailedBalanceCents),
    },
  ];
  const whole = parts.reduce((sum, part) => sum + part.cents, 0);
  return parts.map((part) => ({ ...part, share: whole > 0 ? part.cents / whole : 0 }));
}

// ── Where bookings come from ────────────────────────────────────────────────

export type SourceMode = "count" | "gross";

/** The sources with a hue of their own, in the donut's order; the rest share "Everything else". */
const SOURCE_HUES: Partial<Record<BookingSource, string>> = {
  DIRECT: "var(--chart-1)",
  REFERRAL: "var(--chart-2)",
  BROKER: "var(--chart-3)",
  WEBSITE: "var(--chart-4)",
  BOATSETTER: "var(--chart-5)",
  GETMYBOAT: "var(--chart-6)",
};

const REST_HUE = "var(--chart-other)";

/** The donut's slice for every source without a hue. */
export const REST = "REST";
export type SliceId = BookingSource | typeof REST;

const hasOwnHue = (s: BookingSource): boolean => s in SOURCE_HUES;
const sourceHue = (s: BookingSource): string => SOURCE_HUES[s] ?? REST_HUE;

export interface SourceRow {
  source: BookingSource;
  label: string;
  /** Bookings, or cents of GMV. */
  value: number;
  /** Of the total, 0 to 1. */
  share: number;
  hue: string;
}

interface Slice {
  id: SliceId;
  label: string;
  value: number;
  share: number;
  hue: string;
}

/** Bookings by source: with GMV (SourceShares), or counted only (SourceCounts, count mode only). */
type AnySources = SourceShares | SourceCounts;
type AnySourceRow = AnySources["rows"][number];

const valueOf = (mode: SourceMode) => (r: AnySourceRow) =>
  mode === "gross" && "grossCents" in r ? r.grossCents : r.count;
const shareOf = (mode: SourceMode) => (r: AnySourceRow) =>
  mode === "gross" && "grossShare" in r ? r.grossShare : r.share;

/**
 * Every source with a value, largest first (ties in the list's order).
 * Counts alone (no GMV) rank by bookings only.
 */
export function rankedSources(shares: SourceShares, mode: SourceMode): SourceRow[];
export function rankedSources(shares: SourceCounts, mode: "count"): SourceRow[];
export function rankedSources(shares: AnySources, mode: SourceMode): SourceRow[] {
  const value = valueOf(mode);
  const share = shareOf(mode);
  return shares.rows
    .filter((r) => value(r) > 0)
    .map((r) => ({
      source: r.source,
      label: BOOKING_SOURCE_LABELS[r.source],
      value: value(r),
      share: share(r),
      hue: sourceHue(r.source),
    }))
    .sort(
      (a, b) =>
        b.value - a.value || BOOKING_SOURCES.indexOf(a.source) - BOOKING_SOURCES.indexOf(b.source)
    );
}

/** rankedSources for either shape (the overloads keep GMV mode to SourceShares). */
const ranked = (shares: AnySources, mode: SourceMode): SourceRow[] =>
  "totalGrossCents" in shares ? rankedSources(shares, mode) : rankedSources(shares, "count");

/**
 * The donut: the sources with a hue in their fixed order, then one
 * "Everything else" for the rest. Slices at zero are left out. Counts alone
 * (no GMV) draw bookings only.
 */
export function sourceSlices(shares: SourceShares, mode: SourceMode): Slice[];
export function sourceSlices(shares: SourceCounts, mode: "count"): Slice[];
export function sourceSlices(shares: AnySources, mode: SourceMode): Slice[] {
  const rows = ranked(shares, mode);
  const own = BOOKING_SOURCES.filter(hasOwnHue).flatMap((s) => {
    const row = rows.find((r) => r.source === s);
    return row
      ? [{ id: s, label: row.label, value: row.value, share: row.share, hue: row.hue }]
      : [];
  });
  const rest = rows.filter((r) => !hasOwnHue(r.source));
  if (rest.length === 0) return own;
  return [
    ...own,
    {
      id: REST,
      label: "Everything else",
      value: rest.reduce((sum, r) => sum + r.value, 0),
      share: rest.reduce((sum, r) => sum + r.share, 0),
      hue: REST_HUE,
    },
  ];
}

/** The slice a source sits in. */
export const sliceOf = (s: BookingSource): SliceId => (hasOwnHue(s) ? s : REST);

/** A share to a tenth of a percent, as Financials writes it: 0.4249 → "42.5%", 0.5 → "50%". */
export const shareWords = ratioPercent;
