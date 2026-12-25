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
  | "bio"
  | "city"
  | "createdAt"
>;

/** How the person hears from KOS, from their customer record (rules 14.1, 14.2). */
export interface ContactPreferences {
  /** Texts about their trips: given, and not stopped by a STOP reply. */
  texts: boolean;
  /** They replied STOP; only START (or a new opt-in here) turns texts back on. */
  textsStopped: boolean;
  /** News and offers by email: on until they turn it off; for someone who works with KOS, off until they turn it on. */
  marketing: boolean;
  /**
   * What the News row is: its switch; "confirm your email first", while there's no confirmed
   * address to answer for; or no row at all for a broker's own client, whom KOS sends none.
   */
  newsRow: "SWITCH" | "CONFIRM_EMAIL" | "NONE";
  /** Offers and news by text: off until they turn them on (rule 14.9), and stopped by a STOP reply. */
  offerTexts: boolean;
  /**
   * The number those go to, as it's shown: the one KOS has for them. Null: none yet, so there's
   * nothing to turn on. A broker's own client has no row, as for News.
   */
  offerTextsPhone: string | null;
}

export interface ProfileOverview {
  /** The soonest booked trip with a date, else the soonest upcoming one: what the overview leads with. */
  nextTrip: MyTripCard | null;
  /** Every other upcoming trip, soonest first. */
  moreUpcoming: MyTripCard[];
  /** Upcoming trips, other than the next one, waiting on the guest to pay (the overview's To do). */
  attention: MyTripCard[];
  stats: TripStats;
}

/** Lifetime numbers from completed charters: My trips' history line, and the app's profile. */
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

/** A booked trip a captain or crew member is on (the captain dashboard, the crew page). */
export interface CaptainAssignment {
  id: string;
  boatName: string;
  boatImage: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  /** The trip's clock. */
  timezone: string;
  guests: number | null;
  pickupLocation: string | null;
}

export interface CaptainSummary {
  profile: Pick<
    CaptainProfileRow,
    "status" | "uscgLicensed" | "licenseType" | "licenseExpiry" | "yearsExperience"
  >;
  upcoming: CaptainAssignment[];
  completedCount: number;
}

/** What the profile's inline editors get back: a message, or errors per field. */
export type ActionResult = ActionResponse<null>;
