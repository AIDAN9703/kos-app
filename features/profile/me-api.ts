import type { ApiMe } from "@/features/profile/me-api.types";
import { REDEMPTION, summarizeLoyalty } from "@/features/profile/loyalty";
import type { AccountUser } from "@/features/profile/profile.types";
import {
  buildOverview,
  firstBooked,
  profileCompletion,
  splitTrips,
} from "@/features/profile/trip-presentation";
import type { MyTripCard } from "@/features/trips/my-trips.types";

/**
 * The app's view of the signed-in person (`GET /api/v1/me`), from the same
 * reads and helpers as /profile, so the two always agree. Fields are copied by
 * name: nothing on the user row reaches the app unless it's listed here. The
 * next trip is the soonest booked one with a date: the app shows no status
 * beside it, so a request or a quote isn't offered as a trip that's on.
 */
export function toApiMe(account: AccountUser, trips: MyTripCard[], now: Date = new Date()): ApiMe {
  const loyalty = summarizeLoyalty(trips);
  const overview = buildOverview(trips, now);
  const next = firstBooked(splitTrips(trips, now).upcoming);
  return {
    id: account.id,
    firstName: account.firstName,
    lastName: account.lastName,
    email: account.email,
    emailVerified: account.emailVerified,
    phone: account.phoneNumber,
    phoneVerified: account.phoneVerified ?? false,
    photo: account.profileImage,
    bio: account.bio,
    city: account.city,
    memberSince: account.createdAt.toISOString(),
    points: {
      balance: loyalty.points,
      pending: loyalty.pendingPoints,
      creditAvailableCents: loyalty.creditAvailableDollars * 100,
      pointsToNextCredit: loyalty.pointsToNextCredit,
      progressPercent: loyalty.progressPercent,
      perCredit: { points: REDEMPTION.points, creditCents: REDEMPTION.creditDollars * 100 },
    },
    stats: overview.stats,
    nextTrip: next
      ? {
          tripRef: next.tripRef,
          boatName: next.boatName,
          photo: next.image,
          startsAt: next.startsAt?.toISOString() ?? null,
          timezone: next.timezone,
          guests: next.guestCount,
          stage: next.stage,
        }
      : null,
    completion: profileCompletion(account).map(({ key, label, done }) => ({ key, label, done })),
  };
}
