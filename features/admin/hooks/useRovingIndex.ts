"use client";

import { useRef, useState, type KeyboardEvent } from "react";

/**
 * One tab stop over a row of items: the arrows (left/right or up/down),
 * Home and End move focus along them, clamped at the ends or wrapping.
 * `onMove` hears where focus went, for a list that picks as it moves.
 */
export function useRovingIndex(
  count: number,
  {
    orientation = "horizontal",
    wrap = false,
    initial = 0,
    onMove,
  }: {
    orientation?: "horizontal" | "vertical";
    wrap?: boolean;
    initial?: number;
    onMove?: (index: number) => void;
  } = {}
) {
  const [index, setIndex] = useState(initial);
  const items = useRef<(HTMLElement | null)[]>([]);
  const last = count - 1;
  const at = Math.max(0, Math.min(index, last));
  const [back, forward] =
    orientation === "horizontal" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];

  const onKeyDown = (e: KeyboardEvent) => {
    let to: number;
    if (e.key === forward) to = wrap ? (at + 1) % count : Math.min(last, at + 1);
    else if (e.key === back) to = wrap ? (at + last) % count : Math.max(0, at - 1);
    else if (e.key === "Home") to = 0;
    else if (e.key === "End") to = last;
    else return;
    e.preventDefault();
    setIndex(to);
    onMove?.(to);
    items.current[to]?.focus();
  };

  /** The ref for item `i`. */
  const refFor = (i: number) => (el: HTMLElement | null) => {
    items.current[i] = el;
  };

  return { index: at, setIndex, onKeyDown, refFor };
}
