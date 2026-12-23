import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A status said once: a short word on a soft fill (a tag, not a pill), or
 * `count`, the round navy unread number. No icons. Map a domain status to a
 * tone in the feature (Chip, StageBadge), never to classes. In Marketing the
 * same tones are solid and fully round (the --badge-* tokens, globals.css).
 */
const badgeVariants = cva(
  "inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-(--badge-radius) px-(--badge-px) text-caption font-semibold",
  {
    variants: {
      tone: {
        neutral: "bg-badge-neutral text-badge-neutral-foreground",
        /** text-info is the navy primary on the site, and blue (never gold) in the admin. */
        info: "bg-badge-info text-badge-info-foreground",
        success: "bg-badge-success text-badge-success-foreground",
        warning: "bg-badge-warning text-badge-warning-foreground",
        destructive: "bg-badge-destructive text-badge-destructive-foreground",
        /** An offer's code. The one tone whose word is a code, in capitals as the guest types it. */
        offer: "bg-badge-offer text-badge-offer-foreground",
        /** An email on its way out. */
        sending: "bg-badge-sending text-badge-sending-foreground",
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
