"use client";

import type { ReactNode } from "react";

/**
 * Pick one of a few, a row each, the picked one cream: an offer for an email, when a campaign
 * goes. Radio buttons underneath, so the arrow keys move between them.
 */
export function Choices<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  describedBy,
}: {
  /** The picked one's id (the first's while none is): where a link to the question lands. */
  id: string;
  /** What's being picked, for screen readers. */
  label: string;
  options: readonly { value: T; content: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  describedBy?: string;
}) {
  const at = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  return (
    <fieldset aria-describedby={describedBy} className="flex min-w-0 flex-col gap-2">
      <legend className="sr-only">{label}</legend>
      {options.map((option, i) => (
        <label
          key={option.value}
          className="relative flex min-h-13 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-card bg-secondary px-4 py-3 text-body text-secondary-foreground transition-colors hover:bg-secondary-hover has-checked:bg-picked has-checked:text-picked-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-card"
        >
          <input
            id={i === at ? id : undefined}
            type="radio"
            name={id}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.content}
        </label>
      ))}
    </fieldset>
  );
}
