import Link from "next/link";
import type { NextSevenDaysVM, ReadinessChip } from "@/features/reports/today.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

/** Readiness in words: plain when it's there, amber when it's missing. */
function Chip({ chip }: { chip: ReadinessChip }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        chip.missing
          ? "bg-warning-soft text-warning ring-warning/40"
          : "bg-glass-strong text-foreground/85 ring-glass-border"
      )}
    >
      {chip.label}
    </span>
  );
}

/**
 * Next 7 days (PORTALS 9.1): every boat leaving on a booked trip, by the day
 * it sails, with its readiness: the owner's OK (or KOS fleet), the captain,
 * and the money. Rows have no buttons; a tap opens the trip.
 */
export function NextSevenDays({ data }: { data: NextSevenDaysVM }) {
  return (
    <GlassPanel
      title="Next 7 days"
      aside={
        <Button
          asChild
          variant="glass"
          className="h-9 rounded-full border-0 px-4 text-[13px] font-semibold"
        >
          <Link href="/admin/calendar">Open Calendar</Link>
        </Button>
      }
      className="gap-4 p-5 md:p-6"
    >
      {data.days.length === 0 ? (
        <p className="px-1 py-4 text-sm text-muted-foreground">No trips in the next 7 days.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {data.days.map((day) => (
            <section
              key={day.date}
              aria-label={day.label}
              className="grid grid-cols-1 gap-1.5 md:grid-cols-[92px_minmax(0,1fr)] md:gap-3"
            >
              <h3 className="px-1 text-[13px] font-semibold text-foreground/85 md:pt-4">
                {day.label}
              </h3>
              <ul className="flex flex-col gap-2">
                {day.rows.map((r) => (
                  <li
                    key={r.tripBoatId}
                    className="relative flex min-h-[52px] flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-glass-inset py-2 pl-3.5 pr-3 transition-colors hover:bg-glass-strong"
                  >
                    <span className="w-[68px] shrink-0 text-sm font-semibold tabular-nums">
                      {r.time}
                    </span>
                    <Link
                      href={`/admin/trips/${r.tripId}`}
                      title={`${r.tripRef} · ${r.boatName}`}
                      className="w-24 shrink-0 truncate text-sm font-semibold outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      {r.boatName}
                    </Link>
                    <span className="min-w-0 flex-[1_1_110px] truncate text-sm">
                      {r.customerName}
                    </span>
                    <span className="w-[70px] shrink-0 text-sm text-muted-foreground">
                      {r.guests}
                    </span>
                    <span className="flex w-full flex-wrap items-center gap-1.5 md:ml-auto md:w-auto">
                      {r.chips.map((c) => (
                        <Chip key={c.label} chip={c} />
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </GlassPanel>
  );
}
