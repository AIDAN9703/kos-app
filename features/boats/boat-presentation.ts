import type { BlockKind, RateUnit, RegionId } from "@/shared/domain/values";

/**
 * Labels and fixed lists for the boat screens (client-safe). The regions are
 * the four 0086 seeds; the region table's CHECK allows no others.
 */

export const REGION_OPTIONS: readonly { id: RegionId; name: string; timezone: string }[] = [
  { id: "miami", name: "Miami", timezone: "America/New_York" },
  { id: "chicago", name: "Chicago", timezone: "America/Chicago" },
  { id: "connecticut", name: "Connecticut", timezone: "America/New_York" },
  { id: "greece", name: "Greece", timezone: "Europe/Athens" },
];

export function regionName(id: RegionId | null | undefined): string | null {
  return REGION_OPTIONS.find((r) => r.id === id)?.name ?? null;
}

export function regionTimezone(id: RegionId | null | undefined): string | null {
  return REGION_OPTIONS.find((r) => r.id === id)?.timezone ?? null;
}

export const RATE_UNIT_LABELS: Record<RateUnit, { one: string; many: string }> = {
  HOUR: { one: "hour", many: "hours" },
  DAY: { one: "day", many: "days" },
  WEEK: { one: "week", many: "weeks" },
};

/** "4 hours", "1 day", "2 weeks". */
export function rateLength(unit: RateUnit, quantity: number): string {
  const words = RATE_UNIT_LABELS[unit];
  return `${quantity} ${quantity === 1 ? words.one : words.many}`;
}

export const BLOCK_KIND_OPTIONS: readonly { kind: BlockKind; label: string }[] = [
  { kind: "MAINTENANCE", label: "Maintenance" },
  { kind: "OWNER_USE", label: "Owner use" },
  { kind: "WEATHER", label: "Weather" },
  { kind: "BLOCK", label: "Blocked" },
];

export function blockKindLabel(kind: string): string {
  return BLOCK_KIND_OPTIONS.find((o) => o.kind === kind)?.label ?? "Blocked";
}

/** Minutes after local midnight → "09:30" (for a time input). */
export function minuteToTime(minute: number | null): string {
  if (minute === null) return "";
  const m = Math.min(minute, 1439);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "09:30" → 570; "" → null. "24:00" is midnight at the end of the day (1440). */
export function timeToMinute(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const minute = Number(match[1]) * 60 + Number(match[2]);
  return minute >= 0 && minute <= 1440 ? minute : null;
}

/** 570 → "9:30 AM". */
export function minuteLabel(minute: number): string {
  if (minute >= 1440) return "midnight";
  const h = Math.floor(minute / 60);
  const m = minute % 60;
  const suffix = h < 12 ? "AM" : "PM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}${m ? `:${String(m).padStart(2, "0")}` : ""} ${suffix}`;
}

/** Dollars typed in a field → cents; "" → null. NaN stays NaN for the caller to refuse. */
export function dollarsToCentsInput(value: string): number | null {
  const trimmed = value.replace(/[$,\s]/g, "");
  if (trimmed === "") return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? Math.round(n * 100) : Number.NaN;
}

/** Cents → "1250.50" for an input; null → "". */
export function centsToDollarsInput(cents: number | null | undefined): string {
  if (cents == null) return "";
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}
