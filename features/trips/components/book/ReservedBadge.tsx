"use client";

import { useEffect, useEffectEvent, useState } from "react";

/** How long the badge counts down before the page checks the time again. */
const SECONDS = 10 * 60;

/**
 * "Reserved for 9:42", in green, across from the booking page's title on an
 * Instant Book boat. The wording is Aidan's call (2026-11-12). The countdown
 * is not a hold yet: nothing holds the time until the guest pays (rule 5.3),
 * and a real ten-minute hold is on the backlog. At zero the page checks the
 * time again (`onCheck`), and the parent gives the badge a new `key`, which
 * starts it over.
 */
export function ReservedBadge({ onCheck }: { onCheck: () => void }) {
  const [left, setLeft] = useState(SECONDS);
  const check = useEffectEvent(onCheck);
  useEffect(() => {
    const timer = setTimeout(() => (left > 0 ? setLeft(left - 1) : check()), 1000);
    return () => clearTimeout(timer);
  }, [left]);

  return (
    <p className="inline-flex items-center gap-2 rounded-full bg-success-soft px-3.5 py-1.5 text-meta font-semibold text-success">
      <span className="size-2 rounded-full bg-success" aria-hidden />
      Reserved for
      <span role="timer" className="tabular-nums">
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
      </span>
    </p>
  );
}
