/**
 * Money Utilities
 *
 * All monetary values in the database are stored as CENTS (bigint).
 * This matches Stripe's API and ensures precision in calculations.
 *
 * RULES:
 * - Database stores cents (e.g., $10.50 = 1050)
 * - Display layer converts to dollars for UI
 * - Never do floating-point math with money - always use integers
 */

// ============================================================================
// CONVERSION FUNCTIONS
// ============================================================================

/**
 * Convert dollars to cents for storage
 * $10.50 → 1050
 */
export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/**
 * Convert cents to dollars for display
 * 1050 → 10.50
 */
export function centsToDollars(cents: number): number {
  return cents / 100;
}

// ============================================================================
// FORMATTING FUNCTIONS
// ============================================================================

/**
 * Format cents as US dollars for display
 * 1050 → "$10.50"
 *
 * @param cents - Amount in cents
 * @param options - Formatting options
 */
function formatCentsAsCurrency(
  cents: number,
  options: {
    showCents?: boolean;
  } = {}
): string {
  const { showCents = true } = options;
  const dollars = centsToDollars(cents);

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: showCents ? 2 : 0,
    maximumFractionDigits: showCents ? 2 : 0,
  }).format(dollars);
}

const compactDollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumSignificantDigits: 3,
});

/**
 * Compact money, to three figures, for chart axes and huge totals:
 * $500 → "$500", $12,500 → "$12.5K", $1,650,000 → "$1.65M".
 */
export function formatCentsCompact(cents: number): string {
  return compactDollars.format(cents / 100);
}

/**
 * Format cents as whole dollars (no cents shown)
 * 1050 → "$11" (rounded)
 * 10000 → "$100"
 */
export function formatCentsAsWholeDollars(cents: number): string {
  return formatCentsAsCurrency(cents, { showCents: false });
}
