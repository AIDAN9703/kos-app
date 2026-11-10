import { formatInTimeZone } from "date-fns-tz";

import { ProfileCard } from "@/features/profile/components/ProfileCard";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { boatTimeWords } from "./guest-status";

/**
 * The trip's facts, label left and value right: the date, the time and how
 * long, the guests, the confirmation code, and the occasion when there is
 * one; the guest's own notes under them. A trip of several boats gives each
 * boat's date, time and guests under its name.
 */
export function TripFactsCard({ trip, className }: { trip: MyTripVM; className?: string }) {
  const several = trip.boats.length > 1;
  const boatFacts = (boat: MyTripVM["boats"][number]) => (
    <>
      <KeyValueRow
        label="Date"
        value={formatInTimeZone(boat.startsAt, trip.timezone, "EEE, MMM d, yyyy")}
      />
      <KeyValueRow label="Time" value={boatTimeWords(boat, trip.timezone)} />
      <KeyValueRow label="Guests" value={boat.guestCount} />
    </>
  );
  const tripFacts = (
    <>
      <KeyValueRow label="Confirmation code" value={trip.tripRef} />
      {trip.occasion ? <KeyValueRow label="Occasion" value={trip.occasion} /> : null}
    </>
  );

  return (
    <ProfileCard title="Trip details" className={className}>
      {several ? (
        <div className="flex flex-col gap-6">
          {trip.boats.map((boat) => (
            <div key={boat.tripBoatId}>
              <h3 className="text-body font-semibold">{boat.name}</h3>
              <KeyValueList className="mt-3">{boatFacts(boat)}</KeyValueList>
            </div>
          ))}
          <KeyValueList className="border-t border-border pt-6">{tripFacts}</KeyValueList>
        </div>
      ) : (
        <KeyValueList>
          {trip.boats[0] ? boatFacts(trip.boats[0]) : null}
          {tripFacts}
        </KeyValueList>
      )}
      {trip.guestNotes ? (
        <div className="mt-6">
          <h3 className="text-meta font-semibold text-muted-foreground">Your notes</h3>
          <p className="mt-1 whitespace-pre-line text-body">{trip.guestNotes}</p>
        </div>
      ) : null}
    </ProfileCard>
  );
}
