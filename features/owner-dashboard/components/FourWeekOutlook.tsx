"use client";

import { Fragment, useState } from "react";
import Image from "next/image";
import { BlockDatesDialog } from "@/features/availability/components/BlockDatesDialog";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { BOAT_FALLBACK_IMAGE } from "../owner-presentation";
import type { BoatOutlook, OutlookDay, OutlookState } from "../owner-insights";
import { OWNER_BLOCK_DOOR } from "./OwnerBoatCalendar";

/** The calendar's blocked stripe (CalendarKey's): the muted text color, thinned, so it shows on white. */
const HATCH =
  "[background-image:repeating-linear-gradient(135deg,color-mix(in_srgb,var(--muted-foreground)_28%,transparent)_0_4px,transparent_4px_9px)]";

/** What a day shows: its state, open, or over (already past where the boat is). */
type DayState = OutlookState | "open" | "over";

const dayState = (boat: BoatOutlook, day: string): DayState =>
  boat.states[day] ?? (day < boat.today ? "over" : "open");

/** The boat calendar's tones (CalendarKey's ITEM_TONES), so a booked day looks the same in both. */
const CELL: Record<DayState, string> = {
  booked: "bg-primary/20 text-primary-strong ring-1 ring-inset ring-primary/50",
  held: "border-[1.5px] border-dashed border-primary/70 bg-primary/10 text-foreground",
  blocked: cn("bg-glass-inset text-muted-foreground ring-1 ring-inset ring-glass-border", HATCH),
  // A hairline, so an open day still reads as a day on white.
  open: "bg-glass-strong text-foreground ring-1 ring-inset ring-glass-border hover:bg-glass-hover",
  over: "bg-glass-inset text-muted-foreground",
};

const WORDS: Record<DayState, string> = {
  booked: "booked",
  held: "held",
  blocked: "blocked",
  open: "open: tap to block it",
  over: "over",
};

type Blocking = { boat: BoatOutlook; day: string };

/**
 * The 4-week outlook (PORTALS 9.10): each boat's next 28 days, booked days
 * solid (the theme's primary), held dashed, blocked hatched. Tap an open day to block it. From lg
 * a row of 28 days under each boat's name; on a phone or tablet each boat
 * is a 7-day-wide calendar of four weeks, so every day is big enough to tap
 * and nothing scrolls sideways. `readOnly` (an admin's "Open as owner")
 * shows the weeks with nothing to block.
 */
export function FourWeekOutlook({
  days,
  boats,
  readOnly = false,
}: {
  days: OutlookDay[];
  boats: BoatOutlook[];
  readOnly?: boolean;
}) {
  const [blocking, setBlocking] = useState<Blocking | null>(null);
  if (boats.length === 0) return null;
  const onBlock = readOnly ? null : setBlocking;
  return (
    <GlassPanel title="4-week outlook">
      {/* The hero's "weekend days open" lands here, with the panel's title still in view. */}
      <div
        id="outlook"
        className="flex scroll-mt-16 flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground"
      >
        <Swatch className={CELL.booked}>Booked</Swatch>
        <Swatch className={CELL.held}>Held</Swatch>
        <Swatch className={CELL.blocked}>Blocked</Swatch>
        <Swatch className={CELL.open}>Open</Swatch>
      </div>

      <PhoneOutlook days={days} boats={boats} onBlock={onBlock} />
      <WideOutlook days={days} boats={boats} onBlock={onBlock} />

      <p className="text-xs text-muted-foreground">
        {readOnly ? "Read-only: nothing to block here." : "Tap an open day to block it."}
      </p>
      {blocking ? (
        <BlockDatesDialog
          boatId={blocking.boat.boatId}
          boatName={blocking.boat.boatName}
          timezone={blocking.boat.timezone}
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

/** `onBlock` null (read-only): open days are only shown, not buttons that block. */
type OutlookProps = {
  days: OutlookDay[];
  boats: BoatOutlook[];
  onBlock: ((b: Blocking) => void) | null;
};

/** What a day says to a screen reader: an open day offers the block only when there is one. */
const dayWords = (state: DayState, canBlock: boolean) =>
  state === "open" && !canBlock ? "open" : WORDS[state];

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
              const state = dayState(boat, d.key);
              return (
                <button
                  key={d.key}
                  type="button"
                  aria-label={`${boat.boatName}, ${d.key}: ${dayWords(state, onBlock !== null)}`}
                  disabled={state !== "open" || !onBlock}
                  onClick={() => onBlock?.({ boat, day: d.key })}
                  className={cn(
                    "flex h-11 flex-col items-center justify-center rounded-lg text-xs leading-tight font-medium tabular-nums transition-colors disabled:cursor-default",
                    CELL[state],
                    // Read-only, an open day doesn't light up under the pointer.
                    !onBlock && state === "open" && "hover:bg-glass-strong",
                    d.key === boat.today && "ring-2 ring-foreground ring-inset"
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
                const state = dayState(boat, d.key);
                return (
                  <td key={d.key} className="p-0">
                    <button
                      type="button"
                      aria-label={`${boat.boatName}, ${d.key}: ${dayWords(state, onBlock !== null)}`}
                      disabled={state !== "open" || !onBlock}
                      onClick={() => onBlock?.({ boat, day: d.key })}
                      className={cn(
                        "block h-8 w-full rounded-md transition-colors disabled:cursor-default",
                        CELL[state],
                        !onBlock && state === "open" && "hover:bg-glass-strong"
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
