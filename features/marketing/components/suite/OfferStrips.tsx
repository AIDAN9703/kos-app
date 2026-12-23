import Link from "next/link";
import { OFFERS_PATH, STATUS_CHIP } from "@/features/offers/components/admin/offer-words";
import { cn } from "@/shared/lib/utils/general-utils";
import type { CalendarWeek, OfferStrip } from "./calendar-grid";
import { offerFact } from "./suite-words";

/** A line of strips in pixels, with the gap over it. */
const LINE = 24;
/** On a phone. */
const PHONE_LINE = 6;
/** Between a campaign's block and the first line. */
const GAP = 4;

/** On a phone, only the offers that start or end in the week, on lines of their own from the foot up. */
function phoneLines(strips: OfferStrip[]): { strip: OfferStrip; line: number }[] {
  const edges = strips.filter((s) => s.starts || s.ends);
  const lanes = [...new Set(edges.map((s) => s.lane))].sort((a, b) => b - a);
  return edges.map((strip) => ({ strip, line: lanes.indexOf(strip.lane) }));
}

/** The strips' room at the foot of a day, the same all week, so what's over them never moves. */
export function OfferRoom({ week: { strips, lanes } }: { week: CalendarWeek }) {
  const lines = new Set(phoneLines(strips).map((p) => p.line)).size;
  return (
    <span
      aria-hidden
      style={
        {
          "--room": `${lanes > 0 ? GAP + lanes * LINE : 0}px`,
          "--phone-room": `${lines * PHONE_LINE}px`,
        } as React.CSSProperties
      }
      className="pointer-events-none mt-auto block h-(--phone-room) shrink-0 md:h-(--room)"
    />
  );
}

/**
 * The offers whose strip begins on this day of the week, each its code and discount, then a line
 * across the rest of its days. A press opens the offer. A phone only has a line where one starts
 * or ends: the offers are listed under the grid.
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
  const here = (s: OfferStrip) => s.column === column;
  return (
    <>
      {strips.filter(here).map((s) => (
        <Strip key={s.offer.id} strip={s} bottom={(lanes - 1 - s.lane) * LINE} now={now} />
      ))}
      {phoneLines(strips)
        .filter((p) => here(p.strip))
        .map(({ strip: s, line }) => (
          <span
            key={s.offer.id}
            aria-hidden
            style={{ width: across(s), bottom: 4 + line * PHONE_LINE }}
            className="pointer-events-none absolute left-0 z-10 flex md:hidden"
          >
            <Line strip={s} className="h-0.75" />
          </span>
        ))}
    </>
  );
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
      // The day's own padding, then the lines under this one.
      style={{ width: across(s), bottom: 6 + bottom, height: LINE }}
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
        <span className="truncate font-medium opacity-80">{offer.discount}</span>
      </span>
      <Line strip={s} className="mb-2 h-0.75 transition-colors" />
    </Link>
  );
}

/** The line itself, round where the offer ends, and on a phone where it starts. */
function Line({ strip: s, className }: { strip: OfferStrip; className?: string }) {
  return (
    <span
      className={cn(
        "min-w-0 flex-1",
        s.live
          ? "bg-primary/30 group-hover/strip:bg-primary group-focus-visible/strip:bg-primary"
          : "bg-muted-foreground/25 group-hover/strip:bg-muted-foreground group-focus-visible/strip:bg-muted-foreground",
        s.starts && "max-md:ml-1 max-md:rounded-l-full",
        s.ends && "mr-1.5 rounded-r-full max-md:mr-1",
        className
      )}
    />
  );
}

/** All its days from the first one's left edge, with the lines between the days (Sunday has none). */
const across = ({ column, span }: OfferStrip): string =>
  `calc(${span * 100}% + ${column === 0 ? 0 : span - 1}px)`;
