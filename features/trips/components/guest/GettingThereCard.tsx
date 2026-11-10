import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { detailsByWords, detailsSent, directionsUrl, meetingPlace } from "./guest-status";

/**
 * Where to meet, as a plain block: the pickup or the boat's dock, its
 * parking and directions; until one is set, the marina the boat runs from
 * and when the exact dock comes (with the trip details, 48 hours before).
 */
export function GettingThereCard({
  trip,
  now,
  className,
}: {
  trip: MyTripVM;
  now: Date;
  /** Layout only. */
  className?: string;
}) {
  const several = trip.boats.length > 1;
  return (
    <div className={className}>
      <h3 className="text-lead font-semibold">Getting there</h3>
      <div className="mt-4 flex flex-col gap-5">
        {trip.boats.map((boat) => {
          const place = meetingPlace(boat);
          const directions = directionsUrl(boat);
          const dock = boat.dockInfo?.trim();
          const parking = boat.parkingInfo?.trim();
          const detailsBy = detailsSent(boat.startsAt, now)
            ? null
            : detailsByWords(boat.startsAt, trip.timezone);
          return (
            <div key={boat.tripBoatId}>
              {several ? (
                <h4 className="mb-1 text-meta font-semibold text-muted-foreground">{boat.name}</h4>
              ) : null}
              {place ? (
                <>
                  <p className="whitespace-pre-line text-body font-semibold">{place}</p>
                  {dock && dock !== place ? (
                    <p className="mt-1 whitespace-pre-line text-body text-muted-foreground">
                      {dock}
                    </p>
                  ) : null}
                  {parking ? (
                    <p className="mt-1 text-body text-muted-foreground">Parking: {parking}</p>
                  ) : null}
                  {directions ? (
                    <Button asChild variant="secondary" className="mt-4">
                      <a href={directions} target="_blank" rel="noopener noreferrer">
                        Get directions
                      </a>
                    </Button>
                  ) : null}
                </>
              ) : (
                <>
                  {boat.locationLabel?.trim() ? (
                    <p className="text-body">The boat is based at {boat.locationLabel.trim()}.</p>
                  ) : null}
                  <p className="mt-1 text-body text-muted-foreground">
                    {detailsBy
                      ? `We'll share the exact dock by ${detailsBy}.`
                      : "We'll share the exact dock before your trip."}
                  </p>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
