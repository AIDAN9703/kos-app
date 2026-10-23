import { cn } from "@/shared/lib/utils/general-utils";
import { CHIP_LEGEND, CHIP_TONE_CLASSES } from "./calendar-model";

/** What the chips' tones mean, for a calendar's header (wide screens). */
export function CalendarLegend({ className }: { className?: string }) {
  return (
    <div className={cn("hidden items-center gap-3 lg:flex", className)}>
      {CHIP_LEGEND.map((k) => (
        <span key={k.tone} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn("h-2.5 w-4 rounded-sm ring-1 ring-inset", CHIP_TONE_CLASSES[k.tone])} />
          {k.label}
        </span>
      ))}
    </div>
  );
}
