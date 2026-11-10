import { cn } from "@/shared/lib/utils/general-utils";
import { formatBoatWhen } from "../../trip-presentation";

/**
 * A boat's times on a trip, always in the region's time zone (never the
 * viewer's), e.g. "Sat, Oct 24 · 10:00 AM–2:00 PM". `showYear` adds the year.
 */
export function BoatTimes({
  startsAt,
  endsAt,
  timezone,
  showYear = false,
  className,
}: {
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  showYear?: boolean;
  className?: string;
}) {
  return (
    <time dateTime={startsAt.toISOString()} className={cn("tabular-nums", className)}>
      {formatBoatWhen(startsAt, endsAt, timezone, { year: showYear, tight: true })}
    </time>
  );
}
