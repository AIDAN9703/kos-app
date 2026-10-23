import type { AttentionSeverity } from "@/features/admin/attention";
import { cn } from "@/shared/lib/utils/general-utils";

/** How a Needs attention line reads, wherever it's listed (the desk, the bell). */

/** Severity light: now pulses red, soon is amber, the rest quiet. */
export function Led({ severity }: { severity: AttentionSeverity }) {
  if (severity === 3) {
    return (
      <span aria-hidden className="relative flex size-2">
        <span className="absolute inset-0 animate-ping rounded-full bg-destructive opacity-60" />
        <span className="relative size-2 rounded-full bg-destructive" />
      </span>
    );
  }
  return <span aria-hidden className={cn("size-2 rounded-full", severity === 2 ? "bg-warning" : "bg-muted-foreground/40")} />;
}
