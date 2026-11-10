import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/** A grey placeholder that pulses while content loads. Give it a size (and rounded-full for a circle). */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      data-slot="skeleton"
      className={cn("animate-pulse rounded-control bg-muted", className)}
      {...props}
    />
  );
}

export { Skeleton };
