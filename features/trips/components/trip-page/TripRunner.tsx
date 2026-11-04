"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { RuleViolation } from "@/shared/lib/errors";
import type { TripActionResult } from "../../trip-page.types";

/**
 * How the trip page and the composer call their actions. `run(fn)` calls
 * fn(false); when the change only broke warnings (a boat outside its hours,
 * a captain over their passenger limit, a calendar clash), it asks
 * "continue anyway?" and calls fn(true), which sends acknowledgeWarnings.
 * Then it toasts the result and refreshes the page. `inlineError` skips the
 * error toast for a caller that shows the error itself (a row being edited),
 * or for the errors it picks.
 */
export type RunTripAction = <T>(
  fn: (acknowledgeWarnings: boolean) => Promise<TripActionResult<T>>,
  opts?: {
    quiet?: boolean;
    refresh?: boolean;
    inlineError?: boolean | ((error: string) => boolean);
  }
) => Promise<{ ok: true; data: T } | { ok: false; error: string }>;

const RunnerContext = createContext<RunTripAction | null>(null);

export function TripRunnerProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { toast } = useToast();
  const [asking, setAsking] = useState<RuleViolation[] | null>(null);
  const answer = useRef<((go: boolean) => void) | null>(null);

  const confirm = useCallback(
    (warnings: RuleViolation[]) =>
      new Promise<boolean>((resolve) => {
        answer.current = resolve;
        setAsking(warnings);
      }),
    []
  );

  const close = (go: boolean) => {
    answer.current?.(go);
    answer.current = null;
    setAsking(null);
  };

  const run: RunTripAction = useCallback(
    async (fn, opts = {}) => {
      let result = await fn(false);
      if (!result.success && result.warnings && result.warnings.length > 0) {
        if (!(await confirm(result.warnings))) return { ok: false, error: result.error };
        result = await fn(true);
      }
      if (result.success) {
        if (result.message && !opts.quiet) toast({ title: result.message });
        if (opts.refresh !== false) router.refresh();
        return { ok: true, data: result.data };
      }
      const inline =
        typeof opts.inlineError === "function" ? opts.inlineError(result.error) : opts.inlineError;
      if (!inline) {
        toast({
          title: "That didn't go through",
          description: result.error,
          variant: "destructive",
        });
      }
      return { ok: false, error: result.error };
    },
    [confirm, router, toast]
  );

  return (
    <RunnerContext.Provider value={run}>
      {children}
      <Dialog open={asking !== null} onOpenChange={(open) => !open && close(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-warning" />
              Before you go on
            </DialogTitle>
            <DialogDescription>
              These break a booking rule. You can still go ahead.
            </DialogDescription>
          </DialogHeader>
          <ul className="space-y-2 text-sm">
            {(asking ?? []).map((w) => (
              <li
                key={`${w.code}:${w.message}`}
                className="rounded-xl bg-warning-soft px-3 py-2 text-foreground"
              >
                {w.message}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="glass" size="pill" onClick={() => close(false)}>
              Go back
            </Button>
            <Button size="pill" onClick={() => close(true)}>
              Continue anyway
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </RunnerContext.Provider>
  );
}

export function useTripRunner(): RunTripAction {
  const run = useContext(RunnerContext);
  if (!run) throw new Error("useTripRunner needs a TripRunnerProvider");
  return run;
}
