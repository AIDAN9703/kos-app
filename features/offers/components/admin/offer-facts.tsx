import type { ReactNode } from "react";
import { KeyValueList } from "@/shared/components/blocks/key-value";
import { cn } from "@/shared/lib/utils/general-utils";

/** KeyValueRows at the admin's size: 14px, the labels muted. `className` is for their layout. */
export function OfferFacts({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <KeyValueList
      className={cn("*:text-sm [&_dt]:shrink-0 [&_dt]:text-muted-foreground", className)}
    >
      {children}
    </KeyValueList>
  );
}
