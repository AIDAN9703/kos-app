"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * An on/off pill for picking any number of short options (add-ons, Email
 * and Text). On is a solid neutral pill with a check, not gold: gold is the
 * page's main button.
 */
export function TogglePill({
  on,
  disabled,
  onClick,
  children,
}: {
  on: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold ring-1 ring-inset transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        on
          ? "bg-foreground text-background ring-foreground [&_span]:text-background/70"
          : "bg-glass-inset text-foreground ring-input hover:bg-glass-strong"
      )}
    >
      {on ? <Check className="size-4" aria-hidden /> : null}
      {children}
    </button>
  );
}
