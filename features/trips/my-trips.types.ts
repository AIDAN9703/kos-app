import type { LocalDate } from "@/shared/domain/local-time";
import type { PaymentMethod, PaymentState, PaymentStatus, TripStage } from "@/shared/domain/values";
import type { TripMoney } from "@/shared/money";

/** A trip in the guest's list (/profile/trips). */
export interface MyTripSummary {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  boatName: string;
  image: string | null;
  startsAt: Date | null;
  timezone: string;
  totalCents: number;
  balanceCents: number;
  paymentStatus: PaymentStatus;
  dueDate: LocalDate | null;
}

/** The guest's trip page (/profile/trips/[id]). */
export interface MyTripVM extends MyTripSummary {
  boats: {
    name: string;
    image: string | null;
    startsAt: Date;
    endsAt: Date;
    guestCount: number;
    dockInfo: string | null;
    pickupLocation: string | null;
  }[];
  lines: { label: string; amountCents: number }[];
  money: TripMoney;
  payments: {
    amountCents: number;
    method: PaymentMethod | null;
    state: PaymentState;
    receivedAt: Date | null;
  }[];
  holdExpiresAt: Date | null;
  occasion: string | null;
  /** "Gratuity isn't included" (rule 4.3). */
  gratuityNote: string;
  canPay: boolean;
}
