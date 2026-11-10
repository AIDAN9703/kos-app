import type { LocalDate } from "@/shared/domain/local-time";
import type {
  CommissionBasis,
  CommissionStatus,
  DisputeStatus,
  LineKind,
  PaymentMethod,
  PaymentState,
  PayoutMethod,
  PayoutStatus,
  RateUnit,
  RefundKind,
  RefundStatus,
  TripCostKind,
  TripStage,
} from "@/shared/domain/values";

/** Integer cents, always. */
export type Cents = number;
/** Integer basis points: 10000 = 100%. */
export type Bps = number;

export interface LineFact {
  kind: LineKind;
  amountCents: Cents;
  tripBoatId: string | null;
  kosCostCents: Cents | null;
  refundId: string | null;
}

export interface PaymentFact {
  id: string;
  amountCents: Cents;
  state: PaymentState;
  method: PaymentMethod | null;
  receivedAt: Date | null;
  stripeFeeCents: Cents | null;
}

export interface RefundFact {
  id: string;
  paymentId: string;
  kind: RefundKind;
  amountCents: Cents;
  status: RefundStatus;
  refundedAt: Date | null;
  createdAt: Date;
}

export interface DisputeFact {
  id: string;
  paymentId: string;
  amountCents: Cents;
  status: DisputeStatus;
  closedAt: Date | null;
}

export interface BoatMoneyFact {
  tripBoatId: string;
  ownerAccountId: string;
  ownerIsHouse: boolean;
  ownerPayCents: Cents | null;
  ownerPaySetAt: Date | null;
  captainCostCents: Cents | null;
  startsAt: Date;
  endsAt: Date;
  removedAt: Date | null;
}

export interface CostFact {
  kind: TripCostKind;
  amountCents: Cents;
  tripBoatId: string | null;
}

export interface CommissionFact {
  /** Whose it is (broker.id). */
  brokerId?: string;
  /** The last worked-out amount: final once locked on a Completed trip, or paid. */
  amountCents: Cents;
  status: CommissionStatus;
  /** The broker's rate, frozen on the trip when it was booked; null (or absent) for a fixed amount. */
  rateBps?: Bps | null;
  /** What the rate is a share of, frozen with it; absent reads as the trip price. */
  basis?: CommissionBasis;
  /** When the trip's close (Completed or Cancelled) locked it. */
  lockedAt?: Date | null;
  /** The region-local day it's payable, set when it's locked. */
  payableOn?: LocalDate | null;
}

/** The trip's payment terms, as snapshotted on the trip. */
export interface ScheduleFacts {
  depositBps: Bps;
  balanceDueDays: number;
  /** A staff override of the due date. */
  balanceDueOn: LocalDate | null;
  /** The first active boat's start, as a date in the region's time zone. */
  firstStartLocalDate: LocalDate | null;
  payLater: boolean;
}

/** Everything the money rules read about one trip (loaded by loadTripMoneyFacts). */
export interface TripMoneyFacts {
  tripId: string;
  stage: TripStage;
  serviceFeeBps: Bps;
  closedAt: Date | null;
  lines: LineFact[];
  payments: PaymentFact[];
  refunds: RefundFact[];
  disputes: DisputeFact[];
  boats: BoatMoneyFact[];
  costs: CostFact[];
  commissions: CommissionFact[];
  schedule: ScheduleFacts;
}

/** One owner_payout row. A void row has a negative amount. */
export interface PayoutFact {
  id: string;
  ownerAccountId: string;
  amountCents: Cents;
  reversedCents: Cents;
  method: PayoutMethod;
  status: PayoutStatus;
  paymentId: string | null;
}

export interface RateFact {
  id: string;
  unit: RateUnit;
  quantity: number;
  guestPriceCents: Cents;
  ownerNetCents: Cents | null;
  isActive: boolean;
}
