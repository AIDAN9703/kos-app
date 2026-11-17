import Link from "next/link";
import { formatInTimeZone } from "date-fns-tz";

import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Button } from "@/shared/components/ui/button";
import { boatTimeWords } from "./guest-status";

type Boat = MyTripVM["boats"][number];

/** A boat on the trip: its photo, name, where it runs from and its size, and its page. */
function BoatRow({ boat }: { boat: Boat }) {
  const about = [boat.locationLabel, boat.lengthFt > 0 ? `${boat.lengthFt} ft` : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="flex items-center gap-4">
      <BoatPhoto
        src={boat.image}
        alt=""
        sizes="160px"
        priority
        className="aspect-[4/3] w-28 shrink-0 rounded-card sm:w-36"
      />
      <div className="min-w-0">
        <p className="text-lead font-semibold">{boat.name}</p>
        {about ? <p className="text-meta text-muted-foreground">{about}</p> : null}
        <Button asChild variant="link" size="sm" className="mt-1">
          <Link href={`/boats/${boat.boatId}`}>View boat</Link>
        </Button>
      </div>
    </div>
  );
}

/**
 * The trip itself, once on the page: each boat with its date, its time and
 * how long, and its guests; then the confirmation code, the occasion when
 * there is one, and the guest's own notes. `countdown` ("In 12 days") sits
 * under the date of a trip still ahead.
 */
export function TripFactsCard({
  trip,
  countdown,
  className,
}: {
  trip: MyTripVM;
  countdown: string | null;
  /** Layout only. */
  className?: string;
}) {
  return (
    <ProfileCard title="Your trip" className={className}>
      <div className="flex flex-col gap-6">
        {trip.boats.map((boat) => (
          <div key={boat.tripBoatId}>
            <BoatRow boat={boat} />
            <KeyValueList className="mt-5">
              <KeyValueRow
                label="Date"
                sub={countdown}
                value={formatInTimeZone(boat.startsAt, trip.timezone, "EEE, MMM d, yyyy")}
              />
              <KeyValueRow label="Time" value={boatTimeWords(boat, trip.timezone)} />
              <KeyValueRow label="Guests" value={boat.guestCount} />
            </KeyValueList>
          </div>
        ))}
        <KeyValueList className={trip.boats.length > 1 ? "border-t border-border pt-6" : undefined}>
          <KeyValueRow label="Confirmation code" value={trip.tripRef} />
          {trip.occasion ? <KeyValueRow label="Occasion" value={trip.occasion} /> : null}
        </KeyValueList>
      </div>
      {trip.guestNotes ? (
        <div className="mt-6">
          <h3 className="text-meta font-semibold text-muted-foreground">Your notes</h3>
          <p className="mt-1 text-body whitespace-pre-line">{trip.guestNotes}</p>
        </div>
      ) : null}
    </ProfileCard>
  );
}
