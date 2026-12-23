import type { MyTripCard } from "@/features/trips/my-trips.types";

/**
 * KOS Points: the guest's balance, shown on the KOS Club page (/profile/club).
 *
 * Points are DERIVED, never stored: 1 point per dollar actually paid on a
 * completed charter, read from each trip's paid amount (payments minus refunds).
 * Nothing to migrate, nothing to drift. Redemption is handled by the
 * concierge for now (there is no self-serve redemption flow yet).
 *
 * PROGRAM TERMS ARE PLACEHOLDERS pending business sign-off — the earn and
 * credit rates live here and only here, so changing them is a one-file edit.
 */

export const POINTS_PER_DOLLAR = 1;

/**
 * Whether the KOS Club page names dollars of credit. Off at go-live (APP-STATE 16.3
 * step 5): the terms here are placeholders, and every guest carried over from the old
 * site would otherwise read credit "ready to use". Points still show. Turn it on once
 * the program's terms are agreed.
 */
export const SHOW_CREDIT = false;

/** Charter credit per redemption block: 1,000 points = $50 off a future charter. */
export const REDEMPTION = { points: 1_000, creditDollars: 50 } as const;

export interface LoyaltySummary {
  /** Lifetime points earned on completed charters. */
  points: number;
  /** Points that land when reserved and confirmed trips are completed. */
  pendingPoints: number;
  /** Whole redemption blocks available, as dollars of charter credit. */
  creditAvailableDollars: number;
  /** Points still needed for the next block of credit. */
  pointsToNextCredit: number;
  /** 0–100 progress through the current block toward the next credit. */
  progressPercent: number;
}

/** The points a trip is worth: earned once it's completed, pending while it's booked. */
export function tripPoints(trip: Pick<MyTripCard, "paidCents">): number {
  return Math.floor((trip.paidCents / 100) * POINTS_PER_DOLLAR);
}

/** Pure: everything the points card and its explainer show, from the customer's trips. */
export function summarizeLoyalty(trips: MyTripCard[]): LoyaltySummary {
  const points = trips
    .filter((t) => t.stage === "COMPLETED")
    .reduce((sum, t) => sum + tripPoints(t), 0);
  const pendingPoints = trips
    .filter((t) => t.stage === "RESERVED" || t.stage === "CONFIRMED")
    .reduce((sum, t) => sum + tripPoints(t), 0);
  const intoBlock = points % REDEMPTION.points;

  return {
    points,
    pendingPoints,
    creditAvailableDollars: Math.floor(points / REDEMPTION.points) * REDEMPTION.creditDollars,
    pointsToNextCredit: REDEMPTION.points - intoBlock,
    progressPercent: Math.round((intoBlock / REDEMPTION.points) * 100),
  };
}
