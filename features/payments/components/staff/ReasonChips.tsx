"use client";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A closed "Why" choice as round chips that wrap (the cancel and refund
 * reasons): one picked at a time. Neutral when picked, never gold.
 */
export function ReasonChips<T extends string>({
  label,
  options,
  labels,
  value,
  onChange,
}: {
  /** What the choice is, for screen readers. */
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className={cn(
            "h-9 rounded-full px-4 text-sm font-medium transition-colors",
            value === option
              ? "bg-foreground/15 text-foreground ring-1 ring-inset ring-glass-border"
              : "bg-glass-inset text-muted-foreground hover:text-foreground"
          )}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}
