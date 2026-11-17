"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { GlassColumns } from "@/shared/admin/components/glass";

/** The page area's padding above and below a sticky side (GlassColumns' 3rem). */
const STICKY_MARGINS = 48;
/** The room a sticky side keeps under its panels for their shadow (GlassColumns' pb-5). */
const SHADOW_ROOM = 20;
/** The top bar's height from xl, when the page doesn't set --top-bar-h. */
const TOP_BAR = 73;

/**
 * The trip page's two columns (PORTALS 9.3): the header over Messages, Trip
 * details and the Timeline, and the money card on the side, level with the
 * header's top (after the header on a phone). The money card stays in view
 * while you scroll only when all of it fits on the screen; taller (an
 * admin's Where it goes on a laptop) it scrolls with the page, so no line of
 * it is ever out of reach.
 */
export function TripColumns({
  header,
  side,
  children,
}: {
  header: ReactNode;
  side: ReactNode;
  children: ReactNode;
}) {
  const sideRef = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(false);

  useEffect(() => {
    const el = sideRef.current;
    if (!el) return;
    const check = () => {
      const bar = Number.parseFloat(getComputedStyle(el).getPropertyValue("--top-bar-h"));
      const room = window.innerHeight - (Number.isFinite(bar) ? bar : TOP_BAR) - STICKY_MARGINS;
      // All of it, or it would scroll inside its own box.
      setFits(el.offsetHeight + SHADOW_ROOM <= room);
    };
    check();
    // The card grows and shrinks (a payment, a cost, folding on a phone), and so does the window.
    const observer = new ResizeObserver(check);
    observer.observe(el);
    window.addEventListener("resize", check);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", check);
    };
  }, []);

  return (
    <GlassColumns
      header={header}
      side={
        <div ref={sideRef} className="flex min-w-0 flex-col gap-5">
          {side}
        </div>
      }
      sideLabel="Money"
      sideFirst
      sticky={fits}
    >
      {children}
    </GlassColumns>
  );
}
