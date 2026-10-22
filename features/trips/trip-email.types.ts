import type { TripMoney } from "@/shared/money";

/** What every trip email and text reads (getTripEmailData). */
export interface TripEmailData {
  tripId: string;
  tripRef: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
  tripUrl: string;
  boats: {
    /** Lets a per-boat message (guest.trip_details) pick its boat by id, never by position. */
    tripBoatId: string;
    name: string;
    /** The boat's times in the region's time zone, already worded (formatBoatWhen). */
    localWhen: string;
    dockInfo: string | null;
    pickupLocation: string | null;
    guestCount: number;
  }[];
  lines: { label: string; amountCents: number }[];
  money: TripMoney;
  occasion: string | null;
  timezone: string;
}
