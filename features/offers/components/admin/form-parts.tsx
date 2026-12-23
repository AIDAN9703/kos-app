"use client";

import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import type { OfferField } from "./offer-form-state";

/** Each field's control, for the gold button to go to. */
export const IDS: Record<OfferField, string> = {
  percentBps: "offer-percent",
  amountCents: "offer-amount",
  minCharterCents: "offer-minimum",
  code: "offer-code",
  openTo: "offer-who",
  pickedCustomerIds: "offer-guests",
  startsOn: "offer-starts",
  bookBy: "offer-book-by",
  maxUses: "offer-limit",
  showOnSite: "offer-site",
  name: "offer-name",
};
/** The tiles. */
export const DEAL_ID = "offer-deal";

/** Where a field's hint or error sits, for its control's aria-describedby. */
export const messageId = (id: string): string => `${id}-message`;

/**
 * One question of Make an offer: the question in large type, its answer, then a hint or what's
 * wrong. `id` is the control's (or the first of a group's), so the gold button can go to it.
 */
export function Question({
  id,
  title,
  labels = false,
  hint,
  error,
  aside,
  children,
}: {
  id: string;
  title: string;
  /** The question is its one control's label. */
  labels?: boolean;
  hint?: ReactNode;
  error?: string;
  /** Right of the question: a switch that is the whole answer. */
  aside?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3 border-t border-border pt-5 first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lead font-semibold">
          {labels ? <label htmlFor={id}>{title}</label> : title}
        </h2>
        {aside}
      </div>
      {children}
      {error ? (
        <p id={messageId(id)} className="text-meta text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={messageId(id)} className="text-meta text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </section>
  );
}

/** Two short questions side by side from sm, under one line; one above the other on a phone. */
export function Pair({ children }: { children: ReactNode }) {
  return (
    <div className="grid items-start gap-6 border-t border-border sm:grid-cols-2 sm:pt-5 max-sm:[&>section:first-child]:border-t-0 max-sm:[&>section:first-child]:pt-5 sm:[&>section]:border-t-0 sm:[&>section]:pt-0">
      {children}
    </div>
  );
}

/**
 * Pick one of a few, big: tiles a thumb can't miss, the picked one cream. Radio buttons
 * underneath, so the arrow keys move between them.
 */
export function BigChoices<T extends string>({
  id,
  label,
  options,
  value,
  onChange,
  figures = false,
  invalid = false,
}: {
  /** The first tile's id. */
  id: string;
  /** What's being picked, for screen readers. */
  label: string;
  options: readonly { value: T; label: string; line: string }[];
  value: T | null;
  onChange: (value: T) => void;
  /** Figures ("10%") at the ticket's size, two by two on a phone. Otherwise words, one a row there. */
  figures?: boolean;
  invalid?: boolean;
}) {
  return (
    <fieldset
      aria-describedby={messageId(id)}
      className={cn(
        "grid gap-2.5",
        figures ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-1 sm:grid-cols-3"
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option, i) => (
        <label
          key={option.value}
          className={cn(
            "group flex cursor-pointer rounded-card bg-secondary px-4 text-secondary-foreground transition-colors hover:bg-secondary-hover has-checked:bg-picked has-checked:text-picked-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-offset-2 has-focus-visible:ring-offset-card",
            figures
              ? "min-h-20 flex-col justify-center py-3"
              : "min-h-14 items-center justify-between gap-3 py-2.5 sm:min-h-20 sm:flex-col sm:items-start sm:justify-center sm:gap-0",
            invalid && "ring-2 ring-destructive"
          )}
        >
          <input
            id={i === 0 ? id : undefined}
            type="radio"
            name={id}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          <span className={cn("font-semibold", figures ? "text-display" : "text-body")}>
            {option.label}
          </span>
          <span className="text-meta text-muted-foreground group-has-checked:text-picked-foreground">
            {option.line}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
