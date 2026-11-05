import type { GridItemKind } from "@/features/availability/domain/fleet-calendar";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * How each kind of calendar item looks, the same on the Calendar's fleet grid,
 * a boat's month and the owner's 4-week outlook: trips a tint of the primary
 * (gold on the dark portals, navy for owners), holds dashed, blocks hatched
 * and events from a connected calendar striped blue. On a broker's Calendar
 * everything not theirs is one plain, quiet Busy.
 */
export const ITEM_TONES: Record<GridItemKind, string> = {
  trip: "bg-primary/20 ring-1 ring-inset ring-primary/50 hover:bg-primary/30",
  hold: "border border-dashed border-primary/70",
  // The muted text color, thinned: shows on the dark canvas and on white.
  block:
    "ring-1 ring-inset ring-glass-border [background-image:repeating-linear-gradient(135deg,color-mix(in_srgb,var(--muted-foreground)_28%,transparent)_0_5px,transparent_5px_10px)]",
  import:
    "ring-1 ring-inset ring-info/35 [background-image:repeating-linear-gradient(90deg,color-mix(in_srgb,var(--info)_18%,transparent)_0_2px,color-mix(in_srgb,var(--info)_5%,transparent)_2px_7px)]",
  busy: "bg-glass-strong ring-1 ring-inset ring-glass-border",
};

/** The words on an item, in its kind's color. */
export const ITEM_TEXT_TONES: Record<GridItemKind, string> = {
  trip: "text-primary-strong",
  hold: "text-foreground",
  block: "text-foreground/85",
  import: "text-info",
  busy: "text-muted-foreground",
};

const KEY: { kind: GridItemKind; label: string }[] = [
  { kind: "trip", label: "Trip" },
  { kind: "hold", label: "Held" },
  { kind: "block", label: "Blocked" },
  { kind: "import", label: "Booked elsewhere" },
];

/** A broker's key (5.1): their own trips and holds, and everything else as Busy. */
const OTHERS_BUSY_KEY: { kind: GridItemKind; label: string }[] = [
  { kind: "trip", label: "Your trip" },
  { kind: "hold", label: "Held" },
  { kind: "busy", label: "Busy" },
];

/**
 * The calendar's key: a swatch and a name for each kind of item. `labels`
 * renames a kind for its reader (owners say "Booked" for a trip);
 * `othersBusy` is a broker's key (FleetCalendarVM).
 */
export function CalendarLegend({
  labels,
  othersBusy = false,
  className,
}: {
  labels?: Partial<Record<GridItemKind, string>>;
  othersBusy?: boolean;
  className?: string;
}) {
  return (
    <ul
      aria-label="Key"
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-medium text-muted-foreground",
        className
      )}
    >
      {(othersBusy ? OTHERS_BUSY_KEY : KEY).map((k) => (
        <li key={k.kind} className="flex items-center gap-2">
          <span aria-hidden className={cn("h-3.5 w-5 rounded-md", ITEM_TONES[k.kind])} />
          {labels?.[k.kind] ?? k.label}
        </li>
      ))}
    </ul>
  );
}
