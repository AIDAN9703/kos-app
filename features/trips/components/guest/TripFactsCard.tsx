import { formatInTimeZone } from "date-fns-tz";
import type { ReactNode } from "react";

import { ProfileCard } from "@/features/profile/components/ProfileCard";
import { guestsLabel } from "@/features/profile/trip-presentation";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { cn } from "@/shared/lib/utils/general-utils";
import { boatTimeWords } from "./guest-status";

/**
 * The trip's facts: the date, the time and how long, the guests, the
 * confirmation code, and the occasion and notes when there are some. A trip
 * of several boats gives each boat's own date, time and guests under its name.
 */
export function TripFactsCard({ trip, className }: { trip: MyTripVM; className?: string }) {
  const several = trip.boats.length > 1;
  const boatFacts = (boat: MyTripVM["boats"][number]) => (
    <>
      <Fact label="Date">{formatInTimeZone(boat.startsAt, trip.timezone, "EEE, MMM d, yyyy")}</Fact>
      <Fact label="Time">{boatTimeWords(boat, trip.timezone)}</Fact>
      <Fact label="Guests">{guestsLabel(boat.guestCount)}</Fact>
    </>
  );
  const tripFacts = (
    <>
      <Fact label="Confirmation code">{trip.tripRef}</Fact>
      {trip.occasion ? <Fact label="Occasion">{trip.occasion}</Fact> : null}
      {trip.guestNotes ? (
        <Fact label="Your notes" wide>
          <span className="whitespace-pre-line">{trip.guestNotes}</span>
        </Fact>
      ) : null}
    </>
  );

  return (
    <ProfileCard title="Trip details" className={className}>
      {several ? (
        <div className="space-y-5">
          {trip.boats.map((boat) => (
            <div key={boat.tripBoatId}>
              <h3 className="text-[15px] font-semibold text-primary">{boat.name}</h3>
              <Facts className="mt-1">{boatFacts(boat)}</Facts>
            </div>
          ))}
          <Facts className="-mb-3 border-t border-slate-200/80 pt-2">{tripFacts}</Facts>
        </div>
      ) : (
        <Facts className="-my-3">
          {trip.boats[0] ? boatFacts(trip.boats[0]) : null}
          {tripFacts}
        </Facts>
      )}
    </ProfileCard>
  );
}

/** Hairline rows in two columns from sm; the first row sits right under the title. */
function Facts({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <dl
      className={cn(
        "grid gap-x-8 sm:grid-cols-2",
        "[&>div:first-child]:border-t-0 sm:[&>div:nth-child(2)]:border-t-0",
        className
      )}
    >
      {children}
    </dl>
  );
}

function Fact({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={cn("border-t border-slate-200/80 py-3", wide && "sm:col-span-2")}>
      <dt className="text-[13px] text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-[15px] text-slate-800">{children}</dd>
    </div>
  );
}
