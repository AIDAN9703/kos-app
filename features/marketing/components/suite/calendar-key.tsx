import { cn } from "@/shared/lib/utils/general-utils";
import type { ItemLook } from "./calendar-items";

/** The fill of an item's dot, or its row's edge, on a phone: the color of its status tag. */
export const LOOK_FILL: Record<ItemLook, string> = {
  DRAFT: "bg-muted-foreground",
  SCHEDULED: "bg-info",
  DONE: "bg-success",
  POST: "bg-chart-6",
  ATTENTION: "bg-warning",
};

/** An item's block in the grid, as the admin's Calendar has its trips: a draft dashed as a hold is. */
const LOOK_BLOCK: Record<ItemLook, string> = {
  DRAFT: "border border-dashed border-muted-foreground/70 bg-glass-inset",
  SCHEDULED: "bg-info/20 ring-1 ring-inset ring-info/50",
  DONE: "bg-success/12 ring-1 ring-inset ring-success/40",
  POST: "bg-chart-6/20 ring-1 ring-inset ring-chart-6/70",
  ATTENTION: "bg-warning/12 ring-1 ring-inset ring-warning/50",
};

/** The same block under the pointer: a step more of its own color. */
const LOOK_BLOCK_HOVER: Record<ItemLook, string> = {
  DRAFT: "hover:bg-glass-hover",
  SCHEDULED: "hover:bg-info/30",
  DONE: "hover:bg-success/20",
  POST: "hover:bg-chart-6/30",
  ATTENTION: "hover:bg-warning/20",
};

export const blockClass = (look: ItemLook) => cn(LOOK_BLOCK[look], LOOK_BLOCK_HOVER[look]);

/** What's amber says why in its own words, so it isn't here. */
const KEY: { look: ItemLook; label: string }[] = [
  { look: "DRAFT", label: "Draft" },
  { look: "SCHEDULED", label: "Scheduled" },
  { look: "DONE", label: "Sent or published" },
  { look: "POST", label: "Social post" },
];

/** What the calendar's marks mean: blocks, and on a phone dots. */
export function CalendarKey() {
  return (
    <ul
      aria-label="Legend"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-muted-foreground"
    >
      {KEY.map(({ look, label }) => (
        <li key={look} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={cn("h-3.5 w-5 rounded-md max-md:hidden", LOOK_BLOCK[look])}
          />
          <span aria-hidden className={cn("size-2 rounded-full md:hidden", LOOK_FILL[look])} />
          {label}
        </li>
      ))}
    </ul>
  );
}
