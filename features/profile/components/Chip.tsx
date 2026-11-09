import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The guest side's one chip: a short word on a soft tint, never an icon.
 * Tones are semantic (globals.css), so a chip reads the same on every card.
 */
export type ChipTone = "neutral" | "accent" | "info" | "success" | "destructive" | "muted";

const TONE_CLASSES: Record<ChipTone, string> = {
  neutral: "bg-slate-100 text-slate-700",
  accent: "bg-gold-soft text-gold-deep",
  info: "bg-primary-soft text-primary",
  success: "bg-success-soft text-success",
  destructive: "bg-destructive-soft text-destructive",
  muted: "bg-muted text-muted-foreground",
};

export function Chip({
  tone,
  children,
  className,
}: {
  tone: ChipTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold",
        TONE_CLASSES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}
