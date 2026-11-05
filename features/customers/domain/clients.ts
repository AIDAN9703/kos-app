import { OPEN_STAGES, type TripStage } from "@/shared/domain/values";

/**
 * A broker's Clients (rule 13.3): which of a client's trips the row shows.
 * Pure.
 */

export interface ClientTripFacts {
  tripId: string;
  stage: TripStage;
  /** Its first boat's start; null with no boat on it. */
  startsAt: Date | null;
}

/**
 * The client's next trip (the soonest still open and still to come), or else
 * their latest (the one that starts last). Null with no trips.
 */
export function nextOrLatestTrip<T extends ClientTripFacts>(
  trips: readonly T[],
  now: Date
): T | null {
  const start = (t: T) => t.startsAt?.getTime() ?? Number.NEGATIVE_INFINITY;
  const next = trips
    .filter((t) => OPEN_STAGES.includes(t.stage) && start(t) >= now.getTime())
    .sort((a, b) => start(a) - start(b))[0];
  return next ?? [...trips].sort((a, b) => start(b) - start(a))[0] ?? null;
}
