import Link from "next/link";
import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { TripStatusBadge } from "@/features/profile/components/trips/TripStatusBadge";
import { myTripHref, payHref, tripDate } from "@/features/profile/trip-presentation";
import { timeRange } from "@/shared/domain/when-words";
import { zoneLabel } from "@/shared/domain/zone";
import { TripPriceLines } from "@/features/trips/components/guest/TripPriceLines";
import { lengthWords } from "@/features/trips/domain/money-card-facts";
import type { MyTripVM } from "@/features/trips/my-trips.types";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Button } from "@/shared/components/ui/button";
import { Separator } from "@/shared/components/ui/separator";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import { payNowOf } from "@/shared/money/trip-money";

/**
 * The trip beside the guest's conversation from 1280px (the Boatsetter
 * details panel), scrolling on its own. Below that, the same content opens
 * in TripDetailsSheet.
 */
export function TripDetailsRail({ trip, className }: { trip: MyTripVM; className?: string }) {
  return (
    <aside
      aria-label="Trip details"
      className={cn("min-h-0 overflow-y-auto border-l border-border p-6", className)}
    >
      <TripDetails trip={trip} />
    </aside>
  );
}

/**
 * What the guest needs about the trip they're writing about: its photo and
 * boat, Pay while something can be paid (one primary) and View trip, the
 * facts (the status said here and only here), then the price.
 */
export function TripDetails({ trip }: { trip: MyTripVM }) {
  const first = trip.boats[0] ?? null;
  const tripHref = myTripHref(trip.tripId);
  const guests = trip.boats.reduce((sum, b) => sum + b.guestCount, 0);
  const length = first ? lengthWords(first.startsAt, first.endsAt) : null;

  return (
    <div>
      <h2 className="text-heading font-semibold">Trip details</h2>
      <BoatPhoto
        src={first?.image ?? trip.image}
        alt={first?.name ?? trip.boatName}
        sizes="(min-width: 1536px) 332px, 352px"
        className="mt-5 aspect-[4/3] w-full rounded-card"
      />
      <p className="mt-4 text-lead font-semibold">
        {first?.name ?? (trip.boatName || "Your trip")}
      </p>

      <div className="mt-5 flex flex-col gap-3">
        {trip.canPay ? (
          <>
            <Button asChild size="lg" className="w-full">
              <Link href={payHref(trip.tripId)}>{payWords(trip)}</Link>
            </Button>
            <Button asChild variant="secondary" size="lg" className="w-full">
              <Link href={tripHref}>View trip</Link>
            </Button>
          </>
        ) : (
          <Button asChild size="lg" className="w-full">
            <Link href={tripHref}>View trip</Link>
          </Button>
        )}
      </div>

      <Separator className="my-6" />

      <KeyValueList>
        <KeyValueRow
          label="Status"
          value={
            <TripStatusBadge
              trip={{ stage: trip.stage, balanceCents: trip.balanceCents, overdue: trip.overdue }}
            />
          }
        />
        <KeyValueRow
          label="Date"
          value={
            first
              ? tripDate({ startsAt: first.startsAt, timezone: trip.timezone })
              : "To be confirmed"
          }
        />
        {first ? (
          <KeyValueRow
            label="Time"
            value={`${timeRange(first.startsAt, first.endsAt, trip.timezone)} ${zoneLabel(first.endsAt, trip.timezone)}`}
          />
        ) : null}
        {length ? <KeyValueRow label="Duration" value={length} /> : null}
        <KeyValueRow label="Captain" value={first?.captain?.firstName ?? "To be assigned"} />
        {guests > 0 ? <KeyValueRow label="Guests" value={guests} /> : null}
        {trip.boats.length > 1 ? <KeyValueRow label="Boats" value={trip.boats.length} /> : null}
        <KeyValueRow label="Trip" value={trip.tripRef} />
      </KeyValueList>

      <Separator className="my-6" />
      <TripPriceLines trip={trip} compact />
      <p className="mt-4 text-meta text-muted-foreground">{trip.gratuityNote}</p>
    </div>
  );
}

/** "Pay $519.95", or what reserves a quoted trip ("Pay $250.00 to reserve"), as every Pay asks (payNowOf). */
function payWords(trip: MyTripVM): string {
  const offer = payNowOf(trip.money.options);
  const amount = formatCents(offer?.amountCents ?? trip.balanceCents);
  return trip.stage === "QUOTED" && offer ? `Pay ${amount} to reserve` : `Pay ${amount}`;
}
