"use client";

import { useState } from "react";
import Link from "next/link";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money/cents";
import type { FinancialsVM } from "../money.types";

/** Boats shown before "Show all". */
const SHOWN = 10;

const COLUMNS = "grid-cols-[minmax(0,1fr)_4rem_7rem]";

/**
 * Financials' boats for a month or a year: what KOS keeps from each (its
 * share of every trip it sailed), highest first, ten then Show all. A row
 * opens the boat.
 */
export function BoatsPanel({ boats }: { boats: NonNullable<FinancialsVM["boats"]> }) {
  const [all, setAll] = useState(false);
  const shown = all ? boats : boats.slice(0, SHOWN);
  return (
    <GlassPanel
      flush
      title="Boats"
      aside={
        boats.length > SHOWN ? (
          <Button
            type="button"
            variant="glass"
            size="pill-sm"
            aria-expanded={all}
            onClick={() => setAll(!all)}
          >
            {all ? "Show fewer" : `Show all ${boats.length}`}
          </Button>
        ) : null
      }
    >
      <div
        aria-hidden
        className={cn(
          "grid gap-x-4 border-t border-glass-border px-5 py-2.5 text-[13px] font-medium text-muted-foreground",
          COLUMNS
        )}
      >
        <span>Boat</span>
        <span className="text-right">Trips</span>
        <span className="text-right">KOS keeps</span>
      </div>
      <ul className="divide-y divide-glass-border border-t border-glass-border">
        {shown.map((b) => (
          <li
            key={b.boatId}
            className={cn(
              "relative grid items-center gap-x-4 px-5 py-2.5 text-sm tabular-nums transition-colors hover:bg-glass-inset",
              COLUMNS
            )}
          >
            <Link
              href={`/admin/boats/${b.boatId}`}
              className="truncate font-semibold text-foreground outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
            >
              {b.name}
            </Link>
            <span className="text-right text-foreground">
              <span className="sr-only">Trips </span>
              {b.trips}
            </span>
            <span className="text-right text-foreground">
              <span className="sr-only">KOS keeps </span>
              {formatCents(b.kosKeepsCents)}
            </span>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
