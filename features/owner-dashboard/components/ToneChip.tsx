import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ChipTone } from "../owner-presentation";

const TONES: Record<ChipTone, string> = {
  success: "bg-success-soft text-success ring-success/25",
  info: "bg-info-soft text-info ring-info/25",
  warning: "bg-warning-soft text-warning ring-warning/25",
  muted: "bg-glass-inset text-muted-foreground ring-glass-border",
  destructive: "bg-destructive-soft text-destructive ring-destructive/25",
};

/** A colored chip in the admin's ring style: colored text on a soft fill. */
export function ToneChip({ tone, children, className }: { tone: ChipTone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-semibold whitespace-nowrap ring-1 ring-inset",
        TONES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
