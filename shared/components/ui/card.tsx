import * as React from "react";

import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A real object only: the price or booking summary, an upcoming trip, a
 * system message with an action. Raised on a soft shadow with 16px corners,
 * no edge line (as the boat page's and booking page's price cards) and no
 * padding (callers add p-6). Never a card in a card.
 */
function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn("rounded-card bg-card text-card-foreground shadow-raised", className)}
      {...props}
    />
  );
}

export { Card };
