"use client";

import { useState } from "react";

import { Check } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

/** Longer than this, a description starts folded: more than its five lines hold at any width. */
const LONG_TEXT = 600;

/** How many of a boat's offers show before "Show all". */
const FIRST_OFFERS = 10;

/** A long text folded to a few lines, with a button to read all of it. Line breaks are kept. */
export function FoldedText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > LONG_TEXT;

  return (
    <div>
      <p
        className={cn(
          "text-base leading-7 whitespace-pre-line text-foreground/85",
          long && !open && "line-clamp-5"
        )}
      >
        {text}
      </p>
      {long ? (
        <Button
          variant="secondary"
          size="chip"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-4"
        >
          {open ? "Show less" : "Show more"}
        </Button>
      ) : null}
    </div>
  );
}

/** What a boat offers, ticked, in two columns. Past the first ten, the rest wait behind "Show all". */
export function OfferList({ items }: { items: string[] }) {
  const [open, setOpen] = useState(false);
  const shown = open ? items : items.slice(0, FIRST_OFFERS);

  return (
    <div>
      <ul className="grid grid-cols-1 gap-x-10 gap-y-3 sm:grid-cols-2">
        {shown.map((item, i) => (
          // Owners type these, so two can read the same: the place in the list is the key.
          <li key={i} className="flex items-start gap-3 text-base leading-6 text-foreground/85">
            <Check className="mt-0.5 size-5 shrink-0 text-primary" strokeWidth={2} aria-hidden />
            {item}
          </li>
        ))}
      </ul>
      {items.length > FIRST_OFFERS ? (
        <Button
          variant="secondary"
          size="chip"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-5"
        >
          {open ? "Show fewer" : `Show all ${items.length}`}
        </Button>
      ) : null}
    </div>
  );
}
