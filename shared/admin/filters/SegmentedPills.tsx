"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { useScrollFade } from "@/shared/components/ScrollFade";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Frosted pill groups: pick one of a few (who to show, which dates, which
 * view). The active pill is neutral, not gold: gold is the page's main
 * button. `sm` sits in panel headers. `fill`: on a phone the track takes
 * the row's width and the pills share it, so a short set (the owner's
 * Charters tabs) fits without scrolling.
 *
 * A set that doesn't fit scrolls sideways inside its track, like the top
 * bar's: the track keeps its outline, the pills fade at the end that has
 * more, and the picked pill is scrolled into view. `className` is for the
 * track's place in its row (`self-start`, `min-w-0 flex-1`).
 */

type Size = "sm" | "md";

/**
 * The frosted track: its outline and fill stay whole while the pills inside
 * scroll. As wide as its pills (w-fit, never stretched across a column), at
 * most its row's width.
 */
function trackClass(size: Size, fill: boolean, className?: string) {
  return cn(
    "glass-chip flex w-fit max-w-full shrink-0 overflow-hidden rounded-full",
    size === "sm" ? "h-9" : "h-10",
    fill && "max-sm:w-full",
    className
  );
}

/** The scroller inside the track; its padding is the track's, so a focused pill's ring isn't clipped. */
const scrollerClass =
  "flex min-w-0 flex-1 items-center overflow-x-auto px-1 [scrollbar-width:none]";

function pillClass(active: boolean, size: Size, fill: boolean) {
  return cn(
    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
    size === "sm" ? "h-7 px-3 text-xs" : "h-8 px-3 text-sm",
    // bg-glass: the same tint as the track on the dark portals, a white card on the owner's sand.
    active
      ? "bg-glass text-foreground shadow-sm ring-1 ring-inset ring-glass-border"
      : "text-muted-foreground hover:text-foreground",
    fill && "max-sm:flex-1 max-sm:justify-center max-sm:px-2"
  );
}

export interface SegmentedOption<T> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

/** Buttons that set a value (usually a URL filter). */
export function SegmentedPills<T extends string | null>({
  label,
  options,
  value,
  onChange,
  size = "md",
  fill = false,
  disabled = false,
  className,
}: {
  /** What the group chooses, for screen readers ("Show", "Dates"). */
  label: string;
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: Size;
  fill?: boolean;
  /** Locks the pills, e.g. while the change they made saves. */
  disabled?: boolean;
  className?: string;
}) {
  const { ref, style } = useScrollFade<HTMLDivElement>(value);
  return (
    <div className={trackClass(size, fill, className)}>
      <div ref={ref} style={style} role="tablist" aria-label={label} className={scrollerClass}>
        {options.map(({ value: optionValue, label: optionLabel, icon: Icon, count }) => {
          const active = optionValue === value;
          return (
            <button
              key={optionLabel}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              onClick={() => onChange(optionValue)}
              className={pillClass(active, size, fill)}
            >
              {Icon ? <Icon className="size-3.5" /> : null}
              {optionLabel}
              {count != null ? (
                <span className="tabular-nums opacity-60">{count.toLocaleString("en-US")}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The same pills as links between pages (Campaigns | Contacts). */
export function SegmentedNav({
  label,
  links,
  activeHref,
  fill = false,
  className,
}: {
  label: string;
  /** `count` shows dimmed after the label, as in SegmentedPills. */
  links: { href: string; label: string; count?: number }[];
  activeHref: string;
  fill?: boolean;
  className?: string;
}) {
  // Scrolls the current page's pill into view sideways only, and only when the page changes,
  // so a save or a refresh never pulls the page back up to the tabs.
  const { ref, style } = useScrollFade<HTMLDivElement>(activeHref);
  return (
    <nav aria-label={label} className={trackClass("md", fill, className)}>
      <div ref={ref} style={style} className={scrollerClass}>
        {links.map((link) => {
          const active = link.href === activeHref;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={cn(pillClass(active, "md", fill), "px-4")}
            >
              {link.label}
              {link.count != null ? (
                <span className="tabular-nums opacity-60">
                  {link.count.toLocaleString("en-US")}
                </span>
              ) : null}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
