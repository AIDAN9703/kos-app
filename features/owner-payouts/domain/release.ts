import type { PayoutHold } from "@/shared/money";

/**
 * Releasing owner pay (Luke's B37): an owner is paid for a trip only once a
 * super admin has released that boat's pay. Direct deposit, and pay already
 * held in their Stripe balance, go to their bank on the daily run after the
 * Release; a Zelle is sent by hand, and Mark sent is the super admin's
 * release of it. A release stands while the pay is as it was: any later
 * decision on owner pay (owner_pay_set_at after it), or the boat moving to
 * another owner, needs a new one. Pure, client-safe.
 */

/** A trip boat's release taken back: it moved to another owner, who waits for their own. */
export const NO_RELEASE = { ownerPayReleasedAt: null, ownerPayReleasedByUserId: null } as const;

/** When the boat's pay was released, while that release stands; null when it waits for one. */
export function standingRelease(r: {
  ownerPayReleasedAt: Date | null;
  ownerPaySetAt: Date | null;
}): Date | null {
  if (r.ownerPayReleasedAt === null) return null;
  if (r.ownerPaySetAt !== null && r.ownerPaySetAt.getTime() > r.ownerPayReleasedAt.getTime()) {
    return null;
  }
  return r.ownerPayReleasedAt;
}

/** What toReleaseCents reads of a payout line (owner-payouts' PayoutLine has it). */
export interface ReleaseLineFacts {
  /** The trip is over and nothing holds its pay. */
  payable: boolean;
  /** The daily run pays it (direct deposit, set up before the trip ended). */
  autoPaid: boolean;
  isHouse: boolean;
  hold: PayoutHold | null;
  releasedAt: Date | null;
  position: { unpaidCents: number; heldCents: number };
}

/**
 * What of one trip boat's pay goes to the owner's bank by a deposit: all of
 * what isn't there yet when the daily run pays it, else only what's already
 * held in their Stripe balance (a card payment split before they chose Zelle,
 * or before they set up direct deposit again); the rest goes by Zelle.
 */
export function bankPartCents(line: ReleaseLineFacts): number {
  const unpaid = Math.max(0, line.position.unpaidCents);
  return line.autoPaid ? unpaid : Math.min(unpaid, Math.max(0, line.position.heldCents));
}

/**
 * What waits for a super admin's Release on one trip boat: its bank part
 * (bankPartCents), the trip over, nothing holding it, not released. 0 when
 * there's nothing to release. The one rule behind Money's To release, Needs
 * you's Release rows and the owner face's Release.
 */
export function toReleaseCents(line: ReleaseLineFacts): number {
  if (line.isHouse || !line.payable || line.hold !== null) return 0;
  if (line.releasedAt !== null) return 0;
  return bankPartCents(line);
}
