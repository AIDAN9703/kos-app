import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * A read-only row in the person page's row style (EditableField's look, with
 * no Edit). `action` sits where EditableField puts its pencil: the Access
 * row's, which opens its own editor.
 */
export function ReadOnlyRow({
  label,
  children,
  action,
}: {
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-4 last:border-b-0">
      <div className="min-w-0">
        <p className="text-[13px] text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-[15px] text-foreground">{children}</div>
      </div>
      {action}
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

/** A read-only email or phone with its Verified chip, the way the editable row shows it. */
export function VerifiedValue({ value, verified }: { value: ReactNode; verified: boolean }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      {value}
      <VerifiedChip verified={verified} />
    </span>
  );
}
