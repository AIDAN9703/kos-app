import { formatInTimeZone } from "date-fns-tz";

import { BoatPhoto } from "@/features/profile/components/BoatPhoto";
import { formatBoatWhen } from "@/features/trips/trip-presentation";
import { localDate } from "@/shared/domain/local-time";
import { withZone } from "@/shared/domain/zone";
import { Section } from "@/shared/components/ui/section";

/**
 * What's being booked, at the top of the booking page: the boat, then the
 * day, time and guests picked on its page (the page's back arrow goes there
 * to change them). The time is the boat's own (its region's clock) and says
 * so: the guest pays here, and may be in another zone.
 */
export function TripSummary({
  boat,
  startsAt,
  endsAt,
  timezone,
  length,
  guests,
}: {
  boat: { title: string; image: string | null; location: string | null };
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  /** The picked length as the boat page names it ("4 hours"), when it's one of the boat's. */
  length: string | undefined;
  guests: number;
}) {
  // A trip within one day reads as a day and a time; a longer one as its start and end.
  const oneDay = localDate(startsAt, timezone) === localDate(endsAt, timezone);
  const rows = [
    {
      name: "Date",
      value: oneDay
        ? formatInTimeZone(startsAt, timezone, "EEEE, MMMM d, yyyy")
        : formatBoatWhen(startsAt, endsAt, timezone, { year: true, zone: true }),
    },
    oneDay
      ? {
          name: "Time",
          value: `${formatInTimeZone(startsAt, timezone, "h:mm a")} – ${withZone(endsAt, timezone, "h:mm a")}`,
        }
      : null,
    length ? { name: "Length", value: length } : null,
    { name: "Guests", value: `${guests} ${guests === 1 ? "guest" : "guests"}` },
  ].filter((row) => row !== null);

  return (
    <>
      <div className="flex items-center gap-5 pb-8">
        <BoatPhoto
          src={boat.image}
          alt=""
          sizes="160px"
          priority
          className="aspect-[4/3] w-32 shrink-0 rounded-card sm:w-40"
        />
        <div className="min-w-0">
          <p className="text-heading font-semibold text-foreground">{boat.title}</p>
          {boat.location ? (
            <p className="mt-1 text-body text-muted-foreground">{boat.location}</p>
          ) : null}
        </div>
      </div>

      <Section title="Your trip">
        <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 text-body">
          {rows.map((row) => (
            <div key={row.name} className="contents">
              <dt className="text-muted-foreground">{row.name}</dt>
              <dd className="text-foreground">{row.value}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </>
  );
}
