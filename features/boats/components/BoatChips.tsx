import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

type Tone = "success" | "warning" | "danger" | "info" | "neutral" | "muted";

const TONES: Record<Tone, string> = {
  success: "bg-success-soft text-success ring-success/40",
  warning: "bg-warning-soft text-warning ring-warning/40",
  danger: "bg-destructive-soft text-destructive ring-destructive/40",
  info: "bg-info-soft text-info ring-info/40",
  neutral: "bg-glass-inset text-foreground/85 ring-glass-border",
  muted: "bg-glass-inset text-muted-foreground ring-glass-border",
};

/** A chip on the boats list and the boat page: ring style, soft fill, no icon. */
export function BoatChip({
  tone,
  className,
  children,
}: {
  tone: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset",
        TONES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

/** Live, or hidden: "Owner listing" while an owner's new listing waits to be set up. */
export function BoatStatusChip({
  active,
  awaitingSetup,
}: {
  active: boolean;
  awaitingSetup: boolean;
}) {
  return (
    <BoatChip tone={active ? "success" : "muted"}>
      {active ? "Live" : awaitingSetup ? "Owner listing" : "Hidden"}
    </BoatChip>
  );
}
