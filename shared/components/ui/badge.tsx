import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A status said once: a short word on a soft fill (a tag, not a pill), or
 * `count`, the round navy unread number. No icons. Map a domain status to a
 * tone in the feature (Chip, StageBadge), never to classes.
 */
const badgeVariants = cva(
  "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-caption font-semibold",
  {
    variants: {
      tone: {
        /** A picked choice's light tint (foreground at 10%), but solid: it also sits on photos. */
        neutral:
          "bg-[color-mix(in_srgb,var(--foreground)_10%,var(--glass-surface))] text-foreground",
        /** text-info is the navy primary on the site, and blue (never gold) in the admin. */
        info: "bg-info-soft text-info",
        success: "bg-success-soft text-success",
        warning: "bg-warning-soft text-warning",
        destructive: "bg-destructive-soft text-destructive",
        /** An offer's code. The one tone whose word is a code, in capitals as the guest types it. */
        offer: "bg-primary-soft tracking-wide text-primary-strong",
        count:
          "h-5 min-w-5 justify-center rounded-full bg-primary px-1.5 text-primary-foreground tabular-nums",
      },
    },
    defaultVariants: {
      tone: "neutral",
    },
  }
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>;

type BadgeProps = React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>;

function Badge({ className, tone, ...props }: BadgeProps) {
  return <span data-slot="badge" className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export { Badge };
