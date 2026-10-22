import type { PayoutMethod, PayoutStatus, TripStage } from "@/shared/domain/values";
import type { PayoutHold, PayoutPosition } from "@/shared/money";

/** One trip boat's owner pay: what's owed, paid, held and waiting, and whether it can go out. */
export interface PayoutLine {
  tripBoatId: string;
  tripId: string;
  tripRef: string;
  ownerAccountId: string;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  stage: TripStage;
  position: PayoutPosition;
  hold: PayoutHold | null;
  /** The trip is over and nothing holds it. */
  payable: boolean;
  /** The daily run pays it: direct deposit, and the trip ended after it was set up. */
  autoPaid: boolean;
  isHouse: boolean;
  /** Owner pay suggested after a cancellation or a dropped boat (rules 9.3, 7.5). */
  suggestedAfterCancelCents: number | null;
}

/** One owner_payout row. A void row has a negative amount and voidsPayoutId. */
export interface PayoutRecord {
  id: string;
  tripBoatId: string;
  amountCents: number;
  reversedCents: number;
  method: PayoutMethod;
  status: PayoutStatus;
  reference: string | null;
  paidAt: Date | null;
  voidsPayoutId: string | null;
  /** The void row's id when this row was voided. */
  voidedBy: string | null;
  createdAt: Date;
}

/** An owner's payouts, for the owner portal and the admin owner page. */
export interface OwnerPayouts {
  lines: PayoutLine[];
  history: PayoutRecord[];
  owedNowCents: number;
  heldCents: number;
}

/** What the daily payout run did. */
export interface PayoutRun {
  released: number;
  releasedCents: number;
  madeUpCents: number;
  reversedCents: number;
  waiting: number;
  failed: number;
}

/**
 * How an owner gets paid: direct deposit through Stripe, or Zelle (moved from
 * owner-accounts.types.ts).
 */
export interface OwnerPayoutSetup {
  /** What they chose; null until they choose. */
  payoutMethod: "STRIPE" | "ZELLE" | null;
  zelleContact: string | null;
  /** They've started direct deposit setup with Stripe. */
  stripeStarted: boolean;
  /** Stripe has everything it needs; KOS can send payouts. */
  stripeReady: boolean;
  stripeBankLast4: string | null;
}
