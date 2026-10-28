"use client";

import { useState } from "react";
import Image from "next/image";
import { BlockDatesDialog } from "@/features/availability/components/BlockDatesDialog";
import { GlassPanel } from "@/shared/admin/components/glass";
import { cn } from "@/shared/lib/utils/general-utils";
import { BOAT_FALLBACK_IMAGE } from "../owner-presentation";
import type { BoatOutlook, OutlookDay, OutlookState } from "../owner-insights";
import { OWNER_BLOCK_DOOR } from "./OwnerBoatCalendar";

const HATCH = "[background-image:repeating-linear-gradient(135deg,var(--glass-strong)_0_4px,transparent_4px_9px)]";

const CELL: Record<OutlookState | "open", string> = {
  booked: "bg-primary shadow-[0_0_12px_-2px_var(--primary)]",
  held: "border-[1.5px] border-dashed border-primary/70 bg-primary/10",
  blocked: cn("bg-glass-inset", HATCH),
  open: "bg-glass-inset hover:bg-glass-strong",
};

const WORDS: Record<OutlookState | "open", string> = {
  booked: "booked",
  held: "held",
  blocked: "blocked",
  open: "open: tap to block it",
};

/**
 * The 4-week outlook (PORTALS 9.10): boats by 28 days, booked days gold,
 * held dashed, blocked hatched. Tap an open day to block it. Scrolls
 * sideways on a phone.
 */
export function FourWeekOutlook({ days, boats, className }: { days: OutlookDay[]; boats: BoatOutlook[]; className?: string }) {
  const [blocking, setBlocking] = useState<{ boat: BoatOutlook; day: string } | null>(null);
  if (boats.length === 0) return null;
  return (
    <GlassPanel title="4-week outlook" className={cn("scroll-mt-4", className)}>
      <div id="outlook" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
        <Swatch className={CELL.booked}>Booked</Swatch>
        <Swatch className={CELL.held}>Held</Swatch>
        <Swatch className={CELL.blocked}>Blocked</Swatch>
        <Swatch className="bg-glass-inset ring-1 ring-inset ring-glass-border">Open</Swatch>
      </div>
      <div className="-mx-5 overflow-x-auto px-5 [scrollbar-width:thin]" role="region" aria-label="Your boats, the next 4 weeks" tabIndex={0}>
        <table className="w-full min-w-[760px] border-separate border-spacing-x-[3px] border-spacing-y-1.5">
          <thead>
            <tr>
              <th className="w-40 text-left text-xs font-medium text-muted-foreground">
                <span className="sr-only">Boat</span>
              </th>
              {days.map((d) => (
                <th key={d.key} className="text-center align-bottom font-normal">
                  {d.month ? <span className="block text-[10px] font-semibold text-foreground/80">{d.month}</span> : null}
                  <span className={cn("block text-[10px]", d.weekend ? "text-foreground/80" : "text-muted-foreground")}>{d.weekday}</span>
                  <span
                    className={cn(
                      "mx-auto mt-0.5 flex size-6 items-center justify-center rounded-full text-[11px] tabular-nums",
                      d.today ? "bg-foreground font-semibold text-background" : "text-foreground/80"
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
              <tr key={boat.boatId}>
                <th scope="row" className="pr-3 text-left font-normal">
                  <span className="flex items-center gap-2.5">
                    <span className="relative size-8 shrink-0 overflow-hidden rounded-lg">
                      <Image src={boat.image || BOAT_FALLBACK_IMAGE} alt="" fill sizes="32px" className="object-cover" />
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">{boat.boatName}</span>
                  </span>
                </th>
                {days.map((d) => {
                  const state: OutlookState | "open" = boat.states[d.key] ?? "open";
                  return (
                    <td key={d.key} className="p-0">
                      <button
                        type="button"
                        aria-label={`${boat.boatName}, ${d.key}: ${WORDS[state]}`}
                        disabled={state !== "open"}
                        onClick={() => setBlocking({ boat, day: d.key })}
                        className={cn("block h-8 w-full rounded-md transition-colors disabled:cursor-default", CELL[state])}
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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

function Swatch({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={cn("inline-block size-3.5 rounded-[5px]", className)} />
      {children}
    </span>
  );
}
