"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { verifyStepUpAction } from "@/features/auth/two-factor.actions";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { CodeInput } from "./CodeInput";

/**
 * The step-up: a code from the authenticator app, or one backup code, marks
 * this session as checked. Used on its own (before the admin) and inside the
 * dialogs that change two-factor. Too many wrong codes lock the account's
 * codes for a while; the form says so and waits.
 */
export function StepUpForm({
  onVerified,
  submitLabel = "Continue",
  autoFocus = true,
}: {
  onVerified: () => void | Promise<void>;
  submitLabel?: string;
  autoFocus?: boolean;
}) {
  const [method, setMethod] = useState<"app" | "backup">("app");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  const ready = method === "app" ? code.length === 6 : code.trim().length >= 10;

  const verify = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await verifyStepUpAction({ code: value, method });
    if (result.success) {
      await onVerified();
      setBusy(false);
      return;
    }
    setBusy(false);
    setError(result.fieldErrors?.code?.[0] ?? result.error);
    setLocked(result.problem === "LOCKED");
    if (result.problem === "WRONG_CODE" && method === "app") setCode("");
  };

  const switchMethod = () => {
    setMethod(method === "app" ? "backup" : "app");
    setCode("");
    setError(null);
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void verify(code);
      }}
    >
      {method === "app" ? (
        <CodeInput
          value={code}
          onChange={setCode}
          onComplete={(value) => void verify(value)}
          disabled={busy}
          autoFocus={autoFocus}
        />
      ) : (
        <div className="space-y-2">
          <Label htmlFor="two-factor-backup-code">Backup code</Label>
          <Input
            id="two-factor-backup-code"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="Ab3dE-9xYz1"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
            autoFocus={autoFocus}
            className="h-12 rounded-xl font-mono tracking-wide"
          />
          <p className="text-xs text-muted-foreground">
            One of the codes you saved when you set up two-factor. Each works once.
          </p>
        </div>
      )}

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={switchMethod}
          disabled={busy}
          className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
        >
          {method === "app" ? "Use a backup code" : "Use the authenticator app"}
        </button>
        <Button type="submit" className="min-w-28 rounded-full" disabled={busy || !ready || locked}>
          {busy ? <Loader2 className="animate-spin" /> : submitLabel}
        </Button>
      </div>
      {locked ? (
        <p className="text-xs text-muted-foreground">
          Wait for the lock to pass, then{" "}
          <button
            type="button"
            className="font-medium text-foreground underline-offset-4 hover:underline"
            onClick={() => {
              setLocked(false);
              setError(null);
              setCode("");
            }}
          >
            try again
          </button>
          .
        </p>
      ) : null}
    </form>
  );
}
