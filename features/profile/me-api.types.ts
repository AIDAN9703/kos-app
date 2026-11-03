/**
 * The signed-in person in the app's API (`/api/v1/me`, docs/MOBILE.md): what
 * the website's /profile overview and settings show them about themselves.
 * Never roles, staff flags or anyone else's data.
 */

import type { TripStage } from "@/shared/domain/values";
import type { TripStats } from "@/features/profile/profile.types";

export interface ApiMe {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  emailVerified: boolean;
  phone: string | null;
  phoneVerified: boolean;
  photo: string | null;
  bio: string | null;
  city: string | null;
  /** When the account was made (ISO). */
  memberSince: string;
  /** KOS Points, as /profile's points card works them out (features/profile/loyalty.ts). */
  points: {
    balance: number;
    /** Points that land when booked trips are completed. */
    pending: number;
    creditAvailableCents: number;
    pointsToNextCredit: number;
    progressPercent: number;
    /** The rate: this many points is this much charter credit. */
    perCredit: { points: number; creditCents: number };
  };
  stats: TripStats;
  /** The soonest booked trip with a date. */
  nextTrip: {
    tripRef: string;
    boatName: string;
    photo: string | null;
    /** ISO, or null while the date is open. */
    startsAt: string | null;
    timezone: string;
    guests: number | null;
    stage: TripStage;
  } | null;
  /** The profile checklist /profile shows until it's done. */
  completion: { key: string; label: string; done: boolean }[];
}
