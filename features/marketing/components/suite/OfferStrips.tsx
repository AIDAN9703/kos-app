import Link from "next/link";
import { OFFERS_PATH, STATUS_CHIP } from "@/features/offers/components/admin/offer-words";
import { cn } from "@/shared/lib/utils/general-utils";
import type { CalendarWeek, OfferStrip } from "./calendar-grid";
import { offerFact } from "./suite-words";

/** A line of strips in pixels, with the gap over it. */
const LINE = 24;
/** Between a campaign's block and the first line. */
const GAP = 4;

/** The strips' room at the foot of a day, the same all week, so what's over them never moves. */
export function OfferRoom({ week: { lanes } }: { week: CalendarWeek }) {
  return lanes === 0 ? null : (
    <span
      aria-hidden
      style={{ height: GAP + lanes * LINE }}
      className="pointer-events-none mt-auto block shrink-0 max-md:hidden"
    />
  );
}

/**
 * The offers whose strip begins on this day of the week: the code, then a line across the rest of
 * the days it works. A press opens the offer. A phone has none: its list under the grid says each
 * offer's dates.
 */
export function OfferStrips({
  week: { strips, lanes },
  column,
  now,
}: {
  week: CalendarWeek;
  column: number;
  now: Date;
}) {
  return strips
    .filter((s) => s.column === column)
    .map((s) => (
      <Strip key={s.offer.id} strip={s} bottom={(lanes - 1 - s.lane) * LINE} now={now} />
    ));
}

function Strip({ strip: s, bottom, now }: { strip: OfferStrip; bottom: number; now: Date }) {
  const { offer } = s;
  const facts = [
    offer.code,
    offer.discount,
    offerFact(offer, now),
    ...(s.live ? [] : [STATUS_CHIP[offer.status].label]),
  ];
  return (
    <Link
      href={`${OFFERS_PATH}/${offer.id}`}
      title={facts.join(" · ")}
      aria-label={`Offer ${facts.join(", ")}`}
      // The strips of the weeks after go to the same page as the first.
      tabIndex={s.first ? undefined : -1}
      style={{
        // All its days from the first one's left edge, with the lines between the days (Sunday has none).
        width: `calc(${s.span * 100}% + ${s.column === 0 ? 0 : s.span - 1}px)`,
        // The day's own padding, then the lines under this one.
        bottom: 6 + bottom,
        height: LINE,
      }}
      className="group/strip absolute left-0 z-10 flex items-end outline-none max-md:hidden"
    >
      <span
        className={cn(
          "flex h-5 min-w-0 shrink items-center gap-1.5 rounded-md px-2 text-xs whitespace-nowrap ring-ring transition-colors group-focus-visible/strip:ring-2",
          s.live
            ? "bg-primary-soft text-primary-strong group-hover/strip:bg-primary/35"
            : "bg-glass-strong text-muted-foreground group-hover/strip:bg-glass-hover",
          s.starts ? "ml-1.5" : "rounded-l-none"
        )}
      >
        <span className="font-semibold tracking-wide">{offer.code}</span>
        {s.first ? <span className="truncate font-medium opacity-80">{offer.discount}</span> : null}
      </span>
      <span
        className={cn(
          "mb-2 h-0.75 min-w-0 flex-1 transition-colors",
          s.live
            ? "bg-primary/30 group-hover/strip:bg-primary group-focus-visible/strip:bg-primary"
            : "bg-muted-foreground/25 group-hover/strip:bg-muted-foreground group-focus-visible/strip:bg-muted-foreground",
          s.ends && "mr-1.5 rounded-r-full"
        )}
      />
    </Link>
  );
}
