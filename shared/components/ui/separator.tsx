import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/** A 1px hairline across, in the theme's border color. */
function Separator({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      role="separator"
      data-slot="separator"
      className={cn("h-px w-full shrink-0 bg-border", className)}
      {...props}
    />
  );
}

export { Separator };
