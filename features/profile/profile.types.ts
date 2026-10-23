import type { captainProfiles, users } from "@/database/schema";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import type { ActionResponse } from "@/shared/lib/types/types";

/**
 * Customer-facing profile section (/profile). Everything here is what the
 * signed-in person sees about THEIR OWN account and trips, never another
 * customer's. Staff views of the same rows live in features/trips and
 * features/customers.
 */

type UserRow = typeof users.$inferSelect;
type CaptainProfileRow = typeof captainProfiles.$inferSelect;

/** The person's own account, as the profile screens show and edit it. */
export type AccountUser = Pick<
  UserRow,
  | "id"
  | "firstName"
  | "lastName"
  | "email"
  | "emailVerified"
  | "phoneNumber"
  | "phoneVerified"
  | "profileImage"
  | "username"
  | "bio"
  | "address"
  | "city"
  | "state"
  | "postalCode"
  | "country"
  | "createdAt"
>;

/** How the person hears from KOS, from their customer record (rules 14.1, 14.2). */
export interface ContactPreferences {
  /** Texts about their trips: given, and not stopped by a STOP reply. */
  texts: boolean;
  /** They replied STOP; only START (or a new opt-in here) turns texts back on. */
  textsStopped: boolean;
  /** Marketing email: consent newer than any unsubscribe. */
  marketing: boolean;
  /** They have a customer record (a trip, an inquiry, or a verified email). */
  hasCustomer: boolean;
}

/** A trip the customer needs to act on, shown as a to-do card on the overview. */
export type AttentionItem =
  | { kind: "pay_to_book"; trip: MyTripCard }
  | { kind: "balance"; trip: MyTripCard };

export interface ProfileOverview {
  /** The soonest booked trip with a date, if any. */
  nextTrip: MyTripCard | null;
  /** Every other upcoming trip, soonest first. */
  moreUpcoming: MyTripCard[];
  attention: AttentionItem[];
  stats: TripStats;
}

/** Lifetime numbers from completed charters, for the overview stat tiles. */
export interface TripStats {
  tripsCompleted: number;
  hoursOnWater: number;
  guestsHosted: number;
  boatsSailed: number;
}

export interface ProfileCompletionItem {
  key: "photo" | "phone" | "city" | "bio";
  label: string;
  done: boolean;
  /** Settings anchor that fixes it. */
  href: string;
}

/** A booked trip this captain is on (as the captain or in the crew). */
export interface CaptainAssignment {
  id: string;
  boatName: string;
  boatImage: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  timezone: string | null;
  guests: number | null;
  pickupLocation: string | null;
}

export interface CaptainSummary {
  profile: Pick<
    CaptainProfileRow,
    | "status"
    | "uscgLicensed"
    | "licenseType"
    | "licenseExpiry"
    | "totalTripsCompleted"
    | "yearsExperience"
  >;
  upcoming: CaptainAssignment[];
  completedCount: number;
}

/** What the profile's inline editors get back: a message, or errors per field. */
export type ActionResult = ActionResponse<null>;
