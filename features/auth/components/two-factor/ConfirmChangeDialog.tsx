"use client";

import { useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";

import type { TwoFactorResult } from "@/features/auth/two-factor.actions";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { StepUpForm } from "./StepUpForm";

type Step = "confirm" | "code" | "done";

/**
 * Showing the QR code again, making new backup codes and turning two-factor
 * off. Each asks for the password when the account has one, and the server
 * wants a code from the last 15 minutes: when it says so
 * (STEP_UP_REQUIRED), the dialog asks for one, then runs the change again
 * with the same password.
 */
export function ConfirmChangeDialog<T>({
  open,
  onOpenChange,
  title,
  description,
  actionLabel,
  destructive = false,
  needsPassword,
  run,
  renderResult,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  actionLabel: string;
  destructive?: boolean;
  needsPassword: boolean;
  run: (input: { password?: string }) => Promise<TwoFactorResult<T>>;
  /** What to show once it worked; without it the dialog closes and calls onDone. */
  renderResult?: (data: T) => ReactNode;
  onDone?: () => void;
}) {
  const [step, setStep] = useState<Step>("confirm");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ data: T } | null>(null);

  const reset = () => {
    setStep("confirm");
    setPassword("");
    setBusy(false);
    setError(null);
    setResult(null);
  };

  const close = (next: boolean) => {
    if (busy) return;
    onOpenChange(next);
    if (!next) reset();
  };

  const attempt = async () => {
    setBusy(true);
    setError(null);
    const outcome = await run(needsPassword ? { password } : {});
    setBusy(false);
    if (outcome.success) {
      if (renderResult) {
        setResult({ data: outcome.data });
        setStep("done");
      } else {
        onOpenChange(false);
        reset();
        onDone?.();
      }
      return;
    }
    if (outcome.problem === "STEP_UP_REQUIRED") {
      setStep("code");
      return;
    }
    setStep("confirm");
    setError(outcome.error);
    if (outcome.problem === "WRONG_PASSWORD") setPassword("");
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-md rounded-3xl">
        <DialogHeader>
          <DialogTitle>{step === "code" ? "Enter your code" : title}</DialogTitle>
          <DialogDescription>
            {step === "code"
              ? "To make this change, enter the 6-digit code from your authenticator app."
              : step === "confirm"
                ? description
                : null}
          </DialogDescription>
        </DialogHeader>

        {step === "confirm" ? (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void attempt();
            }}
          >
            {needsPassword ? (
              <div className="space-y-2">
                <Label htmlFor="two-factor-password">Your password</Label>
                <Input
                  id="two-factor-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  autoFocus
                  className="h-11 rounded-xl"
                />
              </div>
            ) : null}
            {error ? (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="glass"
                className="border-0"
                onClick={() => close(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant={destructive ? "destructive" : "default"}
                className="min-w-28 rounded-full"
                disabled={busy || (needsPassword && password.length === 0)}
              >
                {busy ? <Loader2 className="animate-spin" /> : actionLabel}
              </Button>
            </div>
          </form>
        ) : null}

        {step === "code" ? (
          busy ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <StepUpForm onVerified={attempt} submitLabel={actionLabel} />
          )
        ) : null}

        {step === "done" && result && renderResult ? (
          <div className="space-y-5">
            {renderResult(result.data)}
            <div className="flex justify-end">
              <Button type="button" className="min-w-24 rounded-full" onClick={() => close(false)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
