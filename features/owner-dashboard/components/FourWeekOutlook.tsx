"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import { BlockDatesDialog } from "@/features/availability/components/BlockDatesDialog";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { BOAT_FALLBACK_IMAGE } from "../owner-presentation";
import type { BoatOutlook, OutlookDay, OutlookState } from "../owner-insights";
import { OWNER_BLOCK_DOOR } from "./OwnerBoatCalendar";

const HATCH =
  "[background-image:repeating-linear-gradient(135deg,var(--glass-strong)_0_4px,transparent_4px_9px)]";

const CELL: Record<OutlookState | "open", string> = {
  booked: "bg-primary text-primary-foreground shadow-[0_0_12px_-2px_var(--primary)]",
  held: "border-[1.5px] border-dashed border-primary/70 bg-primary/10 text-foreground",
  blocked: cn("bg-glass-inset text-muted-foreground", HATCH),
  open: "bg-glass-inset text-foreground hover:bg-glass-strong",
};

const WORDS: Record<OutlookState | "open", string> = {
  booked: "booked",
  held: "held",
  blocked: "blocked",
  open: "open: tap to block it",
};

type Blocking = { boat: BoatOutlook; day: string };

/**
 * The 4-week outlook (PORTALS 9.10): each boat's next 28 days, booked days
 * gold, held dashed, blocked hatched. Tap an open day to block it. From lg
 * a row of 28 days under each boat's name; on a phone or tablet each boat
 * is a 7-day-wide calendar of four weeks, so every day is big enough to tap
 * and nothing scrolls sideways.
 */
export function FourWeekOutlook({
  days,
  boats,
  className,
}: {
  days: OutlookDay[];
  boats: BoatOutlook[];
  className?: string;
}) {
  const [blocking, setBlocking] = useState<Blocking | null>(null);
  if (boats.length === 0) return null;
  return (
    <GlassPanel title="4-week outlook" className={cn("scroll-mt-4", className)}>
      <div
        id="outlook"
        className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground"
      >
        <Swatch className={CELL.booked}>Booked</Swatch>
        <Swatch className={CELL.held}>Held</Swatch>
        <Swatch className={CELL.blocked}>Blocked</Swatch>
        <Swatch className="bg-glass-inset ring-1 ring-inset ring-glass-border">Open</Swatch>
      </div>

      <PhoneOutlook days={days} boats={boats} onBlock={setBlocking} />
      <WideOutlook days={days} boats={boats} onBlock={setBlocking} />

      <p className="text-xs text-muted-foreground">Tap an open day to block it.</p>
      {blocking ? (
        <BlockDatesDialog
          boatId={blocking.boat.boatId}
          boatName={blocking.boat.boatName}
          timezone={blocking.boat.timezone}
          open
          onOpenChange={(open) => {
            if (!open) setBlocking(null);
          }}
          initialFrom={blocking.day}
          initialTo={blocking.day}
          door={OWNER_BLOCK_DOOR}
        />
      ) : null}
    </GlassPanel>
  );
}

type OutlookProps = { days: OutlookDay[]; boats: BoatOutlook[]; onBlock: (b: Blocking) => void };

/** Below lg: per boat, four weeks as a 7-column calendar, the day's number in each square. */
function PhoneOutlook({ days, boats, onBlock }: OutlookProps) {
  return (
    <div className="flex flex-col gap-5 lg:hidden">
      {boats.map((boat) => (
        <section
          key={boat.boatId}
          aria-label={`${boat.boatName}, the next 4 weeks`}
          className="flex flex-col gap-2.5"
        >
          <BoatName boat={boat} />
          <div className="grid grid-cols-7 gap-1.5 sm:max-w-md">
            {days.slice(0, 7).map((d) => (
              <span
                key={d.key}
                aria-hidden
                className="text-center text-xs font-medium text-muted-foreground"
              >
                {d.weekday}
              </span>
            ))}
            {days.map((d) => {
              const state: OutlookState | "open" = boat.states[d.key] ?? "open";
              return (
                <button
                  key={d.key}
                  type="button"
                  aria-label={`${boat.boatName}, ${d.key}: ${WORDS[state]}`}
                  disabled={state !== "open"}
                  onClick={() => onBlock({ boat, day: d.key })}
                  className={cn(
                    "flex h-11 flex-col items-center justify-center rounded-lg text-xs leading-tight font-medium tabular-nums transition-colors disabled:cursor-default",
                    CELL[state],
                    d.today && "ring-2 ring-foreground ring-inset"
                  )}
                >
                  {d.month ? <span className="font-semibold">{d.month}</span> : null}
                  {d.dayOfMonth}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/** lg and up: the days across the top, and under each boat's name its row of 28. */
function WideOutlook({ days, boats, onBlock }: OutlookProps) {
  return (
    <table
      aria-label="Your boats, the next 4 weeks"
      className="hidden w-full table-fixed border-separate border-spacing-x-[3px] border-spacing-y-1.5 lg:table"
    >
      <thead>
        <tr>
          {days.map((d) => (
            <th key={d.key} className="text-center align-bottom font-normal">
              {d.month ? (
                <span className="block text-xs font-semibold text-foreground/85">{d.month}</span>
              ) : null}
              <span
                className={cn(
                  "block text-xs",
                  d.weekend ? "text-foreground/85" : "text-muted-foreground"
                )}
              >
                {d.weekday}
              </span>
              <span
                className={cn(
                  "mx-auto mt-0.5 flex size-6 items-center justify-center rounded-full text-xs tabular-nums",
                  d.today ? "bg-foreground font-semibold text-background" : "text-foreground/85"
                )}
              >
                {d.dayOfMonth}
              </span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {boats.map((boat) => (
          <Fragment key={boat.boatId}>
            <tr>
              <th colSpan={days.length} className="pt-3 text-left font-normal">
                <BoatName boat={boat} />
              </th>
            </tr>
            <tr>
              {days.map((d) => {
                const state: OutlookState | "open" = boat.states[d.key] ?? "open";
                return (
                  <td key={d.key} className="p-0">
                    <button
                      type="button"
                      aria-label={`${boat.boatName}, ${d.key}: ${WORDS[state]}`}
                      disabled={state !== "open"}
                      onClick={() => onBlock({ boat, day: d.key })}
                      className={cn(
                        "block h-8 w-full rounded-md transition-colors disabled:cursor-default",
                        CELL[state]
                      )}
                    />
                  </td>
                );
              })}
            </tr>
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}

function BoatName({ boat }: { boat: BoatOutlook }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span className="relative size-8 shrink-0 overflow-hidden rounded-lg">
        <Image
          src={boat.image || BOAT_FALLBACK_IMAGE}
          alt=""
          fill
          sizes="32px"
          className="object-cover"
        />
      </span>
      <span className="truncate text-sm font-medium text-foreground">{boat.boatName}</span>
    </span>
  );
}

function Swatch({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("inline-block size-3.5 rounded-[5px]", className)} />
      {children}
    </span>
  );
}
