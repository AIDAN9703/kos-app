import { cn } from "@/shared/lib/utils/general-utils";
import { formatBoatWhen } from "../../trip-presentation";

/**
 * A boat's times on a trip, always in the region's time zone (never the
 * viewer's), e.g. "Sat, Oct 24 · 10:00 AM–2:00 PM". `showZone` adds the
 * zone's short name, for staff working across regions; `showYear` the year.
 */
export function BoatTimes({
  startsAt,
  endsAt,
  timezone,
  showZone = false,
  showYear = false,
  className,
}: {
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  showZone?: boolean;
  showYear?: boolean;
  className?: string;
}) {
  return (
    <time dateTime={startsAt.toISOString()} className={cn("tabular-nums", className)}>
      {formatBoatWhen(startsAt, endsAt, timezone, { zone: showZone, year: showYear, tight: true })}
    </time>
  );
}
