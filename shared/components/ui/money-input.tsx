import * as React from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import { Input } from "./input";

/**
 * A dollar amount: an Input with a leading $ (the one sign a field may
 * carry, UI-GUIDE), the decimal keypad on a phone, and lined-up digits.
 * Takes every Input prop, so the caller keeps its own parsing, checks and
 * aria-invalid. `className` goes to the input: a width or `text-right`.
 */
const MoneyInput = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, ...props }, ref) => (
    <div className="relative min-w-0">
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-3.5 flex items-center text-sm text-muted-foreground"
      >
        $
      </span>
      <Input
        ref={ref}
        inputMode="decimal"
        {...props}
        // pl-7: room for the $.
        className={cn("pl-7 tabular-nums", className)}
      />
    </div>
  )
);
MoneyInput.displayName = "MoneyInput";

export { MoneyInput };
