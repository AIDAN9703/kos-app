import Link from "next/link";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A trip's reference, "KOS-1042", in tabular figures so a column of them
 * lines up. Takes the formatted reference or the trip number. With `href` it
 * links to the trip.
 */
export function TripRef({
  tripRef,
  href,
  className,
}: {
  tripRef: string | number;
  href?: string;
  className?: string;
}) {
  const text = typeof tripRef === "number" ? formatTripRef(tripRef) : tripRef;
  const classes = cn("whitespace-nowrap font-medium tabular-nums", className);
  if (!href) return <span className={classes}>{text}</span>;
  return (
    <Link href={href} className={cn(classes, "hover:underline underline-offset-2")}>
      {text}
    </Link>
  );
}
