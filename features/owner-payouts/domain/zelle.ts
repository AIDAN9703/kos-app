import type { PayoutHold } from "@/shared/money";

/** What zelleToSendCents reads of a payout line (owner-payouts' PayoutLine has it). */
export interface ZelleLineFacts {
  /** The trip is over and nothing holds its pay. */
  payable: boolean;
  /** The daily run pays it (direct deposit, set up before the trip ended). */
  autoPaid: boolean;
  isHouse: boolean;
  hold: PayoutHold | null;
  position: { uncoveredCents: number };
}

/**
 * What's left to send an owner by hand (Zelle) for one trip boat: the trip
 * is over, nothing holds its pay, the daily run won't pay it, and some of it
 * isn't on its way yet (uncovered). KOS fleet is never paid out. 0 when
 * there's nothing to send. The one rule behind Money's Send by Zelle, Needs
 * you's Mark sent rows and the hero's Zelle to send. Pure.
 */
export function zelleToSendCents(line: ZelleLineFacts): number {
  if (line.isHouse || line.autoPaid || !line.payable || line.hold !== null) return 0;
  return Math.max(0, line.position.uncoveredCents);
}
