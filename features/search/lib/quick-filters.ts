/**
 * The ready-made ranges the search offers for a boat's size and the guest's
 * budget: one click on the filter bar (QuickRangeFilter), and the same ones as
 * chips in the full filter panel. An end left null is open: "80 ft and up".
 * Both ends count, as the filters themselves do (a 60 ft boat is in "40 to
 * 60 ft" and in "60 to 80 ft").
 */
export interface RangePreset {
  label: string;
  min: number | null;
  max: number | null;
}

/** Boat length, in feet (`?minLength=&maxLength=`). */
export const LENGTH_PRESETS: RangePreset[] = [
  { label: "Up to 40 ft", min: null, max: 40 },
  { label: "40 to 60 ft", min: 40, max: 60 },
  { label: "60 to 80 ft", min: 60, max: 80 },
  { label: "80 ft and up", min: 80, max: null },
];

/** The all-in "from" price, in dollars (`?minPrice=&maxPrice=`). */
export const PRICE_PRESETS: RangePreset[] = [
  { label: "Under $1,500", min: null, max: 1500 },
  { label: "$1,500 to $3,000", min: 1500, max: 3000 },
  { label: "$3,000 to $5,000", min: 3000, max: 5000 },
  { label: "$5,000 and up", min: 5000, max: null },
];

/** The ready-made range these two ends are, if they are one. A bottom end of 0 is an open one. */
export function presetFor(
  presets: readonly RangePreset[],
  min: number | null,
  max: number | null
): RangePreset | undefined {
  const from = min === 0 ? null : min;
  return presets.find((preset) => preset.min === from && preset.max === max);
}
