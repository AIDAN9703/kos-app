"use client";

import { useRovingIndex } from "@/features/admin/hooks/useRovingIndex";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The Dashboard's figure tabs (PORTALS 9.1): a tile each, a label over a
 * big number, the active one lifted with a gold edge. Two by two, then four
 * across once the panel is wide enough for them (`fit`; it needs an
 * `@container` around it): 44rem for amounts, 38rem for short counts.
 * One tab stop: the arrows, Home and End move along them and pick as they
 * go. Performance and Upcoming trips both draw them.
 */

export interface FigureTab<K extends string> {
  key: K;
  label: string;
  /** The number as it reads: "$412,300", "38". */
  figure: string;
  /** Amber, for a number that asks for work (above zero). */
  warn?: boolean;
}

/** When the tiles go four across, by what they hold. */
const ACROSS = {
  amounts: "@[44rem]:grid-cols-4 @[44rem]:gap-3",
  counts: "@[38rem]:grid-cols-4 @[44rem]:gap-3",
} as const;

export function FigureTabs<K extends string>({
  tabs,
  active,
  onPick,
  idOf,
  panelId,
  label,
  fit = "amounts",
}: {
  tabs: readonly FigureTab<K>[];
  active: K;
  onPick: (key: K) => void;
  idOf: (key: K) => string;
  panelId: string;
  /** The tablist's name: "Figure shown in the chart". */
  label: string;
  /** What the figures are, for when four fit across: amounts ("$412,300") or short counts ("38"). */
  fit?: keyof typeof ACROSS;
}) {
  const roving = useRovingIndex(tabs.length, {
    wrap: true,
    initial: Math.max(
      0,
      tabs.findIndex((t) => t.key === active)
    ),
    onMove: (i) => onPick(tabs[i].key),
  });

  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={roving.onKeyDown}
      className={cn("grid grid-cols-2 gap-2 px-5", ACROSS[fit])}
    >
      {tabs.map((t, i) => {
        const on = t.key === active;
        return (
          <button
            key={t.key}
            ref={roving.refFor(i)}
            type="button"
            role="tab"
            id={idOf(t.key)}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            onClick={() => {
              roving.setIndex(i);
              onPick(t.key);
            }}
            className={cn(
              "group flex w-full min-w-0 flex-col items-start gap-2 rounded-2xl px-4 pt-3.5 pb-4 text-left ring-1 outline-none ring-inset transition-[background-color,box-shadow] duration-200",
              "focus-visible:ring-2 focus-visible:ring-ring",
              on
                ? "bg-glass-strong shadow-[0_10px_24px_-14px_rgb(0_0_0/0.55)] ring-highlight/55"
                : "bg-glass-inset ring-transparent hover:bg-glass-strong"
            )}
          >
            <span
              className={cn(
                "text-[13px] font-medium transition-colors",
                on ? "text-foreground" : "text-muted-foreground group-hover:text-foreground/85"
              )}
            >
              {t.label}
            </span>
            {/* Sized to the tile: "$412,300" fits from 24px two by two to 30px on a wide panel. */}
            <span
              className={cn(
                "text-2xl leading-none font-semibold tracking-tight whitespace-nowrap tabular-nums transition-colors @[44rem]:text-[26px] @[56rem]:text-[30px]",
                t.warn
                  ? "text-warning"
                  : on
                    ? "text-foreground"
                    : "text-foreground/60 group-hover:text-foreground/85"
              )}
            >
              {t.figure}
            </span>
          </button>
        );
      })}
    </div>
  );
}
