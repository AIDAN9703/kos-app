import Link from "next/link";

import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { Button } from "@/shared/components/ui/button";
import { BookingSection } from "./BookingSection";

/**
 * What's being booked, at the top of the booking page: the boat, then the
 * time and guests picked on its page, with the way back there to change them.
 * The time is the boat's own (its region's clock).
 */
export function TripSummary({
  boat,
  startsAt,
  endsAt,
  timezone,
  length,
  guests,
}: {
  boat: { href: string; title: string; image: string | null; location: string | null };
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  /** The picked length as the boat page names it ("4 hours"), when it's one of the boat's. */
  length: string | undefined;
  guests: number;
}) {
  return (
    <>
      <div className="flex items-center gap-4 pb-8">
        <BoatPhoto
          src={boat.image}
          alt=""
          sizes="144px"
          priority
          className="aspect-[4/3] w-28 shrink-0 rounded-control sm:w-36"
        />
        <div className="min-w-0">
          <p className="text-lead font-semibold text-foreground">{boat.title}</p>
          {boat.location ? (
            <p className="mt-0.5 text-meta text-muted-foreground">{boat.location}</p>
          ) : null}
        </div>
      </div>

      <BookingSection
        title="Your trip"
        action={
          <Button asChild variant="link" size="sm">
            <Link href={boat.href}>Change</Link>
          </Button>
        }
      >
        <dl className="space-y-4 text-body">
          <div>
            <dt className="font-semibold text-foreground">Date and time</dt>
            <dd className="text-muted-foreground">
              {formatBoatWhen(startsAt, endsAt, timezone, { year: true })}
              {length ? ` (${length})` : null}
            </dd>
          </div>
          <div>
            <dt className="font-semibold text-foreground">Guests</dt>
            <dd className="text-muted-foreground">
              {guests} {guests === 1 ? "guest" : "guests"}
            </dd>
          </div>
        </dl>
      </BookingSection>
    </>
  );
}
