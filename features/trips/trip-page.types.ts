import type { TimelineItem } from "@/features/history/queries/events.reads";
import type {
  BookedVia,
  BusyKind,
  CancelReason,
  Channel,
  DisputeStatus,
  LineKind,
  LostReason,
  PaymentMethod,
  PaymentState,
  RefundKind,
  RefundReason,
  RefundStatus,
  RegionId,
  TripCostKind,
  TripStage,
} from "@/shared/domain/values";
import type { PayoutHold, TripEconomics, TripMoney } from "@/shared/money";
import type { AttentionFlag } from "./domain/attention";
import type { NextStep } from "./domain/next-step";
import type { TripViewer } from "./trip-access";

/** The staff trip page. Money the viewer may not see (trip:view-economics) is null. */
export interface TripPageVM {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  bookedVia: BookedVia;
  channel: Channel;
  nextStep: NextStep;
  attention: AttentionFlag[];
  customer: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    hasAccount: boolean;
    smsConsent: boolean;
  };
  inquiryId: string | null;
  staff: { userId: string; name: string } | null;
  broughtBy: { brokerId: string; name: string } | null;
  regionId: RegionId | null;
  timezone: string;
  occasion: string | null;
  guestNotes: string | null;
  staffNotes: string | null;
  payLaterReason: string | null;
  close: {
    at: Date;
    by: string | null;
    reason: LostReason | CancelReason;
    note: string | null;
  } | null;
  hold: { kind: BusyKind; expiresAt: Date | null } | null;
  boats: {
    tripBoatId: string;
    boatId: string;
    boatName: string;
    image: string | null;
    ownerName: string;
    ownerIsHouse: boolean;
    startsAt: Date;
    endsAt: Date;
    guestCount: number;
    pickupLocation: string | null;
    captain: { userId: string; name: string } | null;
    crew: { userId: string; name: string; role: string | null }[];
    ownerConfirmedAt: Date | null;
    ownerConfirmedBy: string | null;
    ownerConfirmationNote: string | null;
    removedAt: Date | null;
    removedReason: string | null;
    /** Null without trip:view-economics. */
    ownerPayCents: number | null;
    captainCostCents: number | null;
    payoutHold: PayoutHold | null;
    suggestedOwnerPayCents: number | null;
    importClash: boolean;
  }[];
  lines: {
    id: string;
    kind: LineKind;
    label: string;
    quantity: number;
    unitCents: number;
    amountCents: number;
    tripBoatId: string | null;
    refundId: string | null;
  }[];
  costs:
    | {
        id: string;
        kind: TripCostKind;
        label: string | null;
        vendor: string | null;
        amountCents: number;
        tripBoatId: string | null;
      }[]
    | null;
  money: TripMoney;
  economics: TripEconomics | null;
  payments: {
    id: string;
    amountCents: number;
    method: PaymentMethod | null;
    state: PaymentState;
    reference: string | null;
    receivedAt: Date | null;
    recordedBy: string | null;
    stripeFeeCents: number | null;
    refundableCents: number;
    refunds: {
      id: string;
      kind: RefundKind;
      amountCents: number;
      status: RefundStatus;
      reason: RefundReason;
      note: string | null;
      creditCents: number;
      needsReview: boolean;
      decidedBy: string | null;
      createdAt: Date;
    }[];
    disputes: {
      id: string;
      amountCents: number;
      status: DisputeStatus;
      reason: string | null;
      evidenceDueAt: Date | null;
    }[];
  }[];
  timeline: TimelineItem[];
  viewer: TripViewer;
}
