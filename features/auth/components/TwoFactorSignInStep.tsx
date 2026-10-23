"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Label } from "@/shared/components/ui/label";
import { verifySignInTwoFactor } from "../client/email-auth";
import { authInputClass, authPrimaryButtonClass } from "./auth-ui";
import { OtpInput } from "./OtpInput";

/**
 * The second step of a password sign-in for an account with two-factor on
 * (rule 13.2): Better Auth holds the sign-in until a 6-digit code from the
 * authenticator app, or one backup code, is entered. A challenge that has
 * expired or run out of tries starts over at the password (`onRestart`).
 */
export function TwoFactorSignInStep({
  onSuccess,
  onRestart,
}: {
  onSuccess: () => void | Promise<void>;
  onRestart: () => void;
}) {
  const [kind, setKind] = useState<"app" | "backup">("app");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const ready = kind === "app" ? code.length === 6 : code.trim().length > 0;

  const verify = async () => {
    setBusy(true);
    setError(null);
    const problem = await verifySignInTwoFactor(kind, code);
    if (problem) {
      setBusy(false);
      setError(problem.message);
      setExpired(problem.restart);
      return;
    }
    await onSuccess();
  };

  const switchKind = () => {
    setKind(kind === "app" ? "backup" : "app");
    setCode("");
    setError(null);
  };

  if (expired) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-destructive">{error}</p>
        <Button type="button" className={authPrimaryButtonClass} onClick={onRestart}>
          Back to sign in
        </Button>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !busy) void verify();
      }}
    >
      <p className="text-sm leading-relaxed text-muted-foreground">
        {kind === "app"
          ? "Enter the 6-digit code from your authenticator app."
          : "Enter one of the backup codes you saved when you turned on two-factor. Each works once."}
      </p>
      {kind === "app" ? (
        <div className="space-y-2">
          <Label className="text-sm font-semibold text-foreground">Code</Label>
          <OtpInput value={code} onChange={setCode} disabled={busy} />
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor="sign-in-backup-code" className="text-sm font-semibold text-foreground">
            Backup code
          </Label>
          <Input
            id="sign-in-backup-code"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            disabled={busy}
            className={authInputClass}
          />
        </div>
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button type="submit" className={authPrimaryButtonClass} disabled={busy || !ready}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Continue"}
      </Button>
      <div className="flex items-center justify-between text-sm">
        <button
          type="button"
          onClick={onRestart}
          className="font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          Back
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={switchKind}
          className="font-medium text-primary transition-colors hover:underline disabled:opacity-50"
        >
          {kind === "app" ? "Use a backup code" : "Use the authenticator app"}
        </button>
      </div>
    </form>
  );
}
