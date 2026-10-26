import { assertCents, formatBps } from "./cents";
import type { Bps, Cents } from "./types";

/** The low-margin line shows when KOS keeps is under this share of what the guest pays (PORTALS 8.5). */
export const LOW_MARGIN_BPS: Bps = 800;

/** The amber line's words, on the composer and the money card. */
export const LOW_MARGIN_WORDS = `KOS keeps is under ${formatBps(LOW_MARGIN_BPS)}`;

/**
 * KOS keeps is under 8% of what the guest pays, the guest's whole total
 * (PORTALS 8.5). Exactly 8% isn't under. Compared in integers:
 * keeps × 10000 < total × 800. With nothing to pay, only a loss is low.
 */
export function lowMargin(guestTotalCents: Cents, kosKeepsCents: Cents): boolean {
  const total = BigInt(assertCents(guestTotalCents, "guestTotalCents"));
  const keeps = BigInt(assertCents(kosKeepsCents, "kosKeepsCents"));
  return keeps * BigInt(10_000) < total * BigInt(LOW_MARGIN_BPS);
}
