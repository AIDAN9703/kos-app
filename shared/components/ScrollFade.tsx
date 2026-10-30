"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/** How far a row fades at an end that has more to scroll to (the top bar's track does the same). */
const FADE_PX = 24;

/**
 * Whether a row really scrolls: more overflows than its own side padding.
 * A set that misses fitting by a pixel or two (rounding) only runs into
 * that padding and hides nothing, so it doesn't fade.
 */
function overflows(el: HTMLElement): boolean {
  const { paddingLeft, paddingRight } = getComputedStyle(el);
  const padding = parseFloat(paddingLeft) + parseFloat(paddingRight);
  return el.scrollWidth - el.clientWidth > padding + 1;
}

/**
 * The edge fade for a row that scrolls sideways when it doesn't fit: put
 * `ref` and `style` on the scrolling element. It fades at the end that has
 * more, so a cut-off pill reads as "there's more" rather than as a mistake,
 * and when `selected` changes it scrolls the picked pill (`aria-selected` or
 * `aria-current="page"`) clear of the fade. SegmentedPills and SegmentedNav
 * use it on their tracks.
 */
export function useScrollFade<T extends HTMLElement>(selected?: string | null) {
  const ref = useRef<T>(null);
  const [more, setMore] = useState({ start: false, end: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const scrolls = overflows(el);
      const next = { start: scrolls && el.scrollLeft > 1, end: scrolls && el.scrollLeft < max - 1 };
      setMore((m) => (m.start === next.start && m.end === next.end ? m : next));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Every pill too: a count or a label that changes can resize the row without resizing the box.
    for (const child of Array.from(el.children)) observer.observe(child);
    return () => {
      el.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  // Only sideways, and only when the pick changes (scrollIntoView would move the page too).
  useEffect(() => {
    const el = ref.current;
    const pill = el?.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"]');
    if (!el || !pill || el.scrollWidth <= el.clientWidth) return;
    // Clear of the fade; or, in a row that only runs into its padding (no fade), just whole.
    const margin = overflows(el) ? FADE_PX : 0;
    const box = el.getBoundingClientRect();
    const p = pill.getBoundingClientRect();
    if (p.left < box.left + margin) el.scrollLeft += p.left - box.left - margin;
    else if (p.right > box.right - margin) el.scrollLeft += p.right - box.right + margin;
  }, [selected]);

  const mask =
    more.start || more.end
      ? `linear-gradient(90deg, transparent, #000 ${more.start ? FADE_PX : 0}px, #000 calc(100% - ${more.end ? FADE_PX : 0}px), transparent)`
      : undefined;
  const style: CSSProperties | undefined = mask
    ? { maskImage: mask, WebkitMaskImage: mask }
    : undefined;
  return { ref, style };
}

/**
 * A row that scrolls sideways in its own box, with the edge fade, for a
 * row of anything other than one SegmentedPills or SegmentedNav (those fade
 * by themselves). Give what's inside `max-w-none`, or `shrink-0` children,
 * so the row scrolls rather than squeezing them.
 */
export function ScrollFade({
  children,
  selected,
  className,
}: {
  children: ReactNode;
  /** The picked value: when it changes, its pill is scrolled into view. */
  selected?: string | null;
  className?: string;
}) {
  const { ref, style } = useScrollFade<HTMLDivElement>(selected);
  return (
    <div
      ref={ref}
      style={style}
      // The padding sits inside the scroller, so a focused pill's ring isn't clipped.
      className={cn("-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]", className)}
    >
      {children}
    </div>
  );
}
