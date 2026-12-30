import type { LocalDate } from "@/shared/domain/local-time";
import type { BusyKind, PaymentStatus, RegionId, TripStage } from "@/shared/domain/values";
import type { AttentionFlag } from "./domain/attention";

/** One trip on the trips board. */
export interface BoardRow {
  tripId: string;
  tripRef: string;
  stage: TripStage;
  customerName: string;
  boats: { name: string; startsAt: Date; endsAt: Date }[];
  regionId: RegionId | null;
  timezone: string;
  staffUserId: string | null;
  staffName: string | null;
  totalCents: number;
  paidCents: number;
  balanceCents: number;
  /** What a bank payment still clearing covers (0 with none): not paid yet, and no pay link meanwhile. */
  clearingCents: number;
  paymentStatus: PaymentStatus;
  holdExpiresAt: Date | null;
  dueDate: LocalDate | null;
  attention: AttentionFlag[];
  updatedAt: Date;
}

/** One block on a calendar: a trip, a hold, a block or an imported event. */
export interface CalendarItem {
  kind: "TRIP" | "HOLD" | "BLOCK" | "IMPORTED";
  id: string;
  tripId: string | null;
  tripRef: string | null;
  boatId: string;
  boatName: string;
  startsAt: Date;
  endsAt: Date;
  stage: TripStage | null;
  busyKind: BusyKind | null;
  label: string;
  /** A HOLD while the boat's owner is asked and hasn't answered (PORTALS 7.5): it reads "Owner asked". */
  ownerAsked?: boolean;
}
