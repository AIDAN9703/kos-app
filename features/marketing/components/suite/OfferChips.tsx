import Link from "next/link";
import type { CalendarOffer } from "@/features/marketing/marketing.types";
import {
  offerGroup,
  OFFERS_PATH,
  STATUS_CHIP,
} from "@/features/offers/components/admin/offer-words";
import { cn } from "@/shared/lib/utils/general-utils";
import { offerFact } from "./suite-words";

/**
 * The month's offers in one line over the grid: each one's code, discount and dates, a link to it.
 * Muted once it has stopped. A phone has them after the month's list instead.
 */
export function OfferChips({ offers, now }: { offers: CalendarOffer[]; now: Date }) {
  if (offers.length === 0) return null;
  return (
    <section
      aria-label="Offers"
      className="flex items-start gap-4 border-t border-glass-border px-5 py-3 max-md:hidden"
    >
      <h3 className="text-[13px] leading-7 font-medium text-muted-foreground">Offers</h3>
      <ul className="flex min-w-0 flex-wrap gap-2">
        {offers.map((o) => (
          <li key={o.id} className="min-w-0">
            <OfferChip offer={o} now={now} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function OfferChip({ offer: o, now }: { offer: CalendarOffer; now: Date }) {
  const over = offerGroup(o.status) === "over";
  const facts = [o.discount, offerFact(o, now), ...(over ? [STATUS_CHIP[o.status].label] : [])];
  return (
    <Link
      href={`${OFFERS_PATH}/${o.id}`}
      className={cn(
        "flex h-7 items-center gap-2 rounded-lg px-2.5 text-xs whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
        over
          ? "bg-glass-inset text-muted-foreground hover:bg-glass-strong"
          : "bg-primary-soft hover:bg-primary/30"
      )}
    >
      <span className={cn("font-semibold tracking-wide", over ? null : "text-primary-strong")}>
        {o.code}
      </span>
      <span className="truncate text-muted-foreground tabular-nums">{facts.join(" · ")}</span>
    </Link>
  );
}
