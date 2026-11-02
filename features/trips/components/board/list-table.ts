/**
 * The Trips tables' header and cell padding (the Leads table and the trips
 * table), so both read as one list: 20px at the panel's edges, 8px between
 * columns, an opaque header.
 */
export const HEAD =
  "h-11 bg-glass-solid px-2 text-left text-xs font-medium text-muted-foreground first:pl-5 last:pr-5";
export const CELL = "px-2 py-3 align-middle first:pl-5 last:pr-5";

/** A row's real link (it opens in a new tab), with a visible ring when it has focus. */
export const ROW_LINK =
  "rounded-sm font-semibold text-foreground hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
