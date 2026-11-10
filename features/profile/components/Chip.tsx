import type { ReactNode } from "react";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";

/**
 * The guest side's status tag: a short word on a soft fill, never an icon.
 * The tones are the guest's names for the Badge tones.
 */
export type ChipTone = "neutral" | "accent" | "info" | "success" | "destructive" | "muted";

const BADGE_TONES: Record<ChipTone, BadgeTone> = {
  neutral: "neutral",
  info: "neutral",
  muted: "neutral",
  accent: "info",
  success: "success",
  destructive: "destructive",
};

/** className is for layout only. */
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
    <Badge tone={BADGE_TONES[tone]} className={className}>
      {children}
    </Badge>
  );
}
