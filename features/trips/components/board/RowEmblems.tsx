"use client";

import {
  AlertTriangle,
  Anchor,
  Clock,
  DollarSign,
  RotateCcw,
  UserCheck,
  UserRound,
  UserX,
  type LucideIcon,
} from "lucide-react";
import type { EmblemIcon, EmblemTone, RowEmblem } from "@/features/pipeline/domain/row-emblems";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/shared/components/ui/tooltip";
import { cn } from "@/shared/lib/utils/general-utils";
import { OnCanvas } from "./NextView";

/**
 * A trip row's little round emblems (payment, captain, the owner's answer),
 * as the old board drew them: one glance for how the trip stands, the words
 * in a tooltip and in the aria-label. Inside a TooltipProvider.
 */

const ICONS: Record<EmblemIcon, LucideIcon> = {
  dollar: DollarSign,
  clock: Clock,
  refund: RotateCcw,
  alert: AlertTriangle,
  anchor: Anchor,
  "owner-wait": UserRound,
  "owner-yes": UserCheck,
  "owner-no": UserX,
};

/** Each tone as the chips draw it: a soft fill, a ring, the icon in the color. */
const TONES: Record<EmblemTone, string> = {
  green: "bg-success/15 text-success ring-success/30",
  yellow: "bg-warning/15 text-warning ring-warning/30",
  red: "bg-destructive/15 text-destructive ring-destructive/40",
  sky: "bg-sky-400/15 text-sky-300 ring-sky-400/30",
  orange: "bg-orange-400/15 text-orange-300 ring-orange-400/30",
  pink: "bg-pink-400/15 text-pink-300 ring-pink-400/30",
};

function Emblem({ emblem }: { emblem: RowEmblem }) {
  const Icon = ICONS[emblem.icon];
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span role="img" aria-label={emblem.label} className="inline-flex shrink-0">
          <OnCanvas>
            <span
              className={cn(
                "relative flex size-6 items-center justify-center overflow-hidden rounded-full ring-1 ring-inset",
                TONES[emblem.tone]
              )}
            >
              <Icon aria-hidden className="size-3.5" />
              {emblem.slash ? (
                <span aria-hidden className="absolute h-8 w-px rotate-45 bg-current" />
              ) : null}
            </span>
          </OnCanvas>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">{emblem.label}</TooltipContent>
    </Tooltip>
  );
}

/** The row's emblems, left to right; nothing when it has none. */
export function RowEmblems({ emblems }: { emblems: RowEmblem[] }) {
  if (emblems.length === 0) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {emblems.map((e) => (
        <Emblem key={e.kind} emblem={e} />
      ))}
    </span>
  );
}
