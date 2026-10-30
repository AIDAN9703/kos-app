import Link from "next/link";
import type { NextSevenDaysVM, ReadinessChip } from "@/features/reports/today.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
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
 * and the money. A day is a heading over its rows (split by hairlines, as in
 * Needs you, the last day's running to the panel's foot). Rows have no
 * buttons; a tap opens the trip.
 */
export function NextSevenDays({ data }: { data: NextSevenDaysVM }) {
  return (
    <GlassPanel
      title="Next 7 days"
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href="/admin/calendar">Open Calendar</Link>
        </Button>
      }
      flush={data.days.length > 0}
    >
      {data.days.length === 0 ? (
        <EmptyLine>No trips in the next 7 days.</EmptyLine>
      ) : (
        <div className="flex flex-col gap-4">
          {data.days.map((day, i) => (
            <section key={day.date} aria-label={day.label} className="flex flex-col gap-2">
              <h3 className="px-5 text-[13px] font-semibold text-foreground/85">{day.label}</h3>
              <ul
                className={cn(
                  "divide-y divide-glass-border border-t border-glass-border",
                  i < data.days.length - 1 && "border-b"
                )}
              >
                {day.rows.map((r) => (
                  <li
                    key={r.tripBoatId}
                    className="relative flex min-h-[52px] flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2.5 transition-colors hover:bg-glass-inset"
                  >
                    <span className="w-[68px] shrink-0 text-sm font-semibold tabular-nums text-foreground">
                      {r.time}
                    </span>
                    <Link
                      href={`/admin/trips/${r.tripId}`}
                      title={`${r.tripRef} · ${r.boatName}`}
                      className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring md:w-48 md:flex-none"
                    >
                      {r.boatName}
                    </Link>
                    <span className="min-w-0 basis-full truncate text-sm text-foreground/85 md:flex-1 md:basis-auto">
                      {r.customerName}
                      <span className="text-muted-foreground"> · {r.guests}</span>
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
