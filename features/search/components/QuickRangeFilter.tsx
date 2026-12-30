"use client";

import { Check, ChevronDown } from "lucide-react";

import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import { presetFor, type RangePreset } from "@/features/search/lib/quick-filters";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { parseNumberParam } from "@/shared/lib/utils/search-params-utils";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A filter on the bar that takes one pick: the boat's size, or the budget.
 * Its chip opens the ready-made ranges; picking one filters the boats right
 * away, with no panel and no "Show boats". While a range is on, the chip is
 * navy and reads it ("40 to 60 ft"), so it's also where the filter comes off
 * ("Any size"). A range set in the full panel that isn't one of these shows
 * in its own words (`custom`).
 */
export default function QuickRangeFilter({
  name,
  any,
  presets,
  minKey,
  maxKey,
  custom,
}: {
  /** What the chip says with nothing picked: "Size". */
  name: string;
  /** The pick that takes the filter off: "Any size". */
  any: string;
  presets: readonly RangePreset[];
  /** The URL params the range lives in. */
  minKey: string;
  maxKey: string;
  /** The range that's on, in words, when it isn't one of the ready-made ones. */
  custom: string | null;
}) {
  const { searchParams, updateSearchParams } = useSearchURL();
  const min = parseNumberParam(searchParams.get(minKey));
  const max = parseNumberParam(searchParams.get(maxKey));
  const on = min !== null || max !== null;
  const picked = presetFor(presets, min, max);

  const pick = (preset: RangePreset | null) =>
    updateSearchParams({ [minKey]: preset?.min ?? null, [maxKey]: preset?.max ?? null });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant={on ? "default" : "secondary"} size="chip" className="shrink-0">
          {on ? <span className="sr-only">{name}: </span> : null}
          {on ? (picked?.label ?? custom ?? name) : name}
          <ChevronDown className={on ? undefined : "text-muted-foreground"} aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={8} className="w-52 p-1.5">
        {[null, ...presets].map((preset) => {
          const chosen = preset === null ? !on : preset === picked;
          return (
            <DropdownMenuItem
              key={preset?.label ?? any}
              onSelect={() => pick(preset)}
              className={cn("cursor-pointer justify-between py-2.5", chosen && "font-semibold")}
            >
              {preset?.label ?? any}
              {chosen ? <Check aria-hidden /> : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
