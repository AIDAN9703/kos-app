import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { Button } from "@/shared/components/ui/button";
import { detailsByWords, detailsSent, directionsUrl, meetingPlace } from "./guest-status";

/**
 * Where to meet: the pickup or the boat's dock, its parking and directions;
 * until one is set, the marina the boat runs from and when the exact dock
 * comes (with the trip details, 48 hours before).
 */
export function GettingThereCard({
  trip,
  now,
  className,
}: {
  trip: MyTripVM;
  now: Date;
  className?: string;
}) {
  const several = trip.boats.length > 1;
  return (
    <ProfileCard title="Getting there" className={className}>
      <div className="space-y-5">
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
                <h3 className="mb-1 text-[13px] font-semibold text-slate-500">{boat.name}</h3>
              ) : null}
              {place ? (
                <>
                  <p className="whitespace-pre-line text-[15px] font-semibold text-slate-800">
                    {place}
                  </p>
                  {dock && dock !== place ? (
                    <p className="mt-1 whitespace-pre-line text-[15px] leading-6 text-slate-600">
                      {dock}
                    </p>
                  ) : null}
                  {parking ? (
                    <p className="mt-1 text-[15px] leading-6 text-slate-600">Parking: {parking}</p>
                  ) : null}
                  {directions ? (
                    <Button asChild variant="soft" size="pill" className="mt-4">
                      <a href={directions} target="_blank" rel="noopener noreferrer">
                        Get directions
                      </a>
                    </Button>
                  ) : null}
                </>
              ) : (
                <>
                  {boat.locationLabel?.trim() ? (
                    <p className="text-[15px] leading-6 text-slate-800">
                      The boat is based at {boat.locationLabel.trim()}.
                    </p>
                  ) : null}
                  <p className="mt-1 text-[15px] leading-6 text-slate-600">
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
    </ProfileCard>
  );
}
