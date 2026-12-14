"use client";

import { useEffect, useRef, useState } from "react";
import { animate, useReducedMotion } from "framer-motion";

/**
 * A number that rolls to its new value instead of snapping. The moving
 * digits are hidden from screen readers, which get the settled value.
 * `format` must be a stable function (declare it at module level).
 */
export function RollingNumber({
  value,
  format,
  className,
}: {
  value: number;
  format: (n: number) => string;
  className?: string;
}) {
  const node = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  // React writes the text once; the animation owns it after that.
  const [first] = useState(() => format(value));
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    const el = node.current;
    if (!el || shown.current === value) return;
    if (reduceMotion) {
      shown.current = value;
      el.textContent = format(value);
      return;
    }
    const controls = animate(shown.current, value, {
      duration: 0.8,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (n) => {
        shown.current = n;
        el.textContent = format(Math.round(n));
      },
    });
    return () => controls.stop();
  }, [value, format, reduceMotion]);

  return (
    <span className={className}>
      <span ref={node} aria-hidden>
        {first}
      </span>
      <span className="sr-only">{format(value)}</span>
    </span>
  );
}
