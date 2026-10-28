import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/** A read-only row in the person page's row style (EditableField's look, with no Edit). */
export function ReadOnlyRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="border-b border-border py-4 last:border-b-0">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <div className="mt-0.5 text-[15px] text-foreground">{children}</div>
    </div>
  );
}

/** "Verified" or "Not verified", beside an email or phone. */
export function VerifiedChip({ verified }: { verified: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium",
        verified ? "bg-success-soft text-success" : "bg-warning-soft text-warning"
      )}
    >
      {verified ? "Verified" : "Not verified"}
    </span>
  );
}
