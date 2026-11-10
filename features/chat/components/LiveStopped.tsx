import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * Said once live updates have stopped for good (Live's `stopped`): a grey
 * line and Reload, the only thing that restarts them. className places it.
 */
export function LiveStopped({ className }: { className?: string }) {
  return (
    <p role="status" className={cn("text-meta text-muted-foreground", className)}>
      Live updates stopped.{" "}
      <Button variant="link" size="sm" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </p>
  );
}
