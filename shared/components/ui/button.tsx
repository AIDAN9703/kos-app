import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Flat fills, no gradients, no shadows, no outlines. One `default` (filled
 * primary) per view; every other button is `secondary`, `ghost` or `link`
 * (docs/DESIGN.md). Pass only layout classes in `className`: a missing look
 * is a new variant here.
 */
const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-control font-semibold transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-98 disabled:pointer-events-none disabled:opacity-40 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary-hover",
        ghost: "text-foreground hover:bg-muted",
        link: "text-foreground underline decoration-1 underline-offset-4 hover:decoration-2",
        /** The portals' secondary button: frosted glass, solid steel in Marketing (no border, see UI-GUIDE). */
        glass: "rounded-full bg-control text-control-foreground hover:bg-control-hover",
        /** Only inside a Notice with tone "warning": the button that fixes what it says. */
        ink: "rounded-full bg-ink text-ink-foreground hover:bg-ink-hover",
      },
      size: {
        default: "h-11 px-5 text-body",
        sm: "h-9 px-3.5 text-meta",
        lg: "h-12 px-6 text-body",
        /** A round icon button; give it an aria-label. */
        icon: "size-10 rounded-full",
        /** A small round filter or action chip ("Details"). */
        chip: "h-9 rounded-full px-4 text-meta",
        /** Portals only: the round, fat button, gold with `default`, or `glass`. */
        pill: "h-10 rounded-full px-5 text-meta",
        /** Portals only: the one gold button in a page's bottom bar ("Make the offer"). */
        next: "h-12 rounded-full px-7 text-body",
        /** Portals only: a smaller pill inside a panel row. */
        "pill-sm": "h-9 rounded-full px-4 text-meta",
        /** Portals only: a round icon button; give it an aria-label. */
        "icon-round": "size-9 rounded-full p-0",
      },
    },
    compoundVariants: [{ variant: "link", className: "h-auto px-0 active:scale-100" }],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  };

function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
