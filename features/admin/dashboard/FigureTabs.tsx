"use client";

import { useRovingIndex } from "@/features/admin/hooks/useRovingIndex";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The Dashboard's figure tabs (PORTALS 9.1): a label over a big number,
 * the active tab carrying the gold rule. Two by two, four across once the
 * panel is 44rem wide (it needs an `@container` around it). One tab stop:
 * the arrows, Home and End move along them and pick as they go. Performance
 * and Upcoming trips both draw them.
 */

export interface FigureTab<K extends string> {
  key: K;
  label: string;
  /** The number as it reads: "$412,300", "38". */
  figure: string;
  /** Amber, for a number that asks for work (above zero). */
  warn?: boolean;
}

/** Hairlines between the tabs: two by two, four across once the panel is 44rem wide. */
const TAB_LINES = [
  "border-r @max-[44rem]:border-b",
  "@max-[44rem]:border-b @[44rem]:border-r",
  "border-r",
  "",
] as const;

export function FigureTabs<K extends string>({
  tabs,
  active,
  onPick,
  idOf,
  panelId,
  label,
}: {
  tabs: readonly FigureTab<K>[];
  active: K;
  onPick: (key: K) => void;
  idOf: (key: K) => string;
  panelId: string;
  /** The tablist's name: "Figure shown in the chart". */
  label: string;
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
      className="grid grid-cols-2 border-y border-glass-border @[44rem]:grid-cols-4"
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
              "group relative flex w-full min-w-0 flex-col items-start gap-1.5 border-glass-border px-5 pt-3.5 pb-4 text-left outline-none transition-colors",
              "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              TAB_LINES[i % TAB_LINES.length],
              on ? "bg-glass-inset" : "hover:bg-glass-inset"
            )}
          >
            {/* The gold rule, over the hairline above. */}
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-0 -top-px h-0.5 bg-highlight transition-transform duration-300 ease-out",
                on ? "scale-x-100" : "scale-x-0"
              )}
            />
            <span
              className={cn(
                "text-[13px] font-medium transition-colors",
                on ? "text-foreground" : "text-muted-foreground group-hover:text-foreground/85"
              )}
            >
              {t.label}
            </span>
            {/* Sized to the tab: "$412,300" fits from 24px two by two to 30px on a wide panel. */}
            <span
              className={cn(
                "text-2xl leading-none font-semibold tracking-tight whitespace-nowrap transition-colors @[44rem]:text-[26px] @[56rem]:text-[30px]",
                t.warn
                  ? "text-warning"
                  : on
                    ? "text-foreground"
                    : "text-foreground/55 group-hover:text-foreground/80"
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
