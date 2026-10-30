"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";

import { confirmEnrollmentAction, startEnrollmentAction } from "@/features/auth/two-factor.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { Field } from "@/shared/components/ui/field";
import { BackupCodes } from "./BackupCodes";
import { CodeInput } from "./CodeInput";
import { TotpQr } from "./TotpQr";

type Setup = { totpUri: string; backupCodes: string[] };

/**
 * Setting up two-factor, in three steps: start (with the password, when the
 * account has one), scan the QR code and enter the first code, then save the
 * backup codes. The first code turns it on and signs this device in again,
 * already checked; the codes step stays up until Done.
 */
export function EnrollTwoFactor({
  required,
  hasPassword,
  onStart,
  onFinish,
}: {
  /** Admins need it to use the admin (REQUIRE_ADMIN_2FA). */
  required: boolean;
  hasPassword: boolean;
  /** Setup has begun: keep this flow on screen while the page refreshes under it. */
  onStart: () => void;
  onFinish: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"intro" | "scan" | "codes">("intro");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    const result = await startEnrollmentAction(hasPassword ? { password } : {});
    setBusy(false);
    if (result.success) {
      onStart();
      setSetup(result.data);
      setCode("");
      setStep("scan");
      return;
    }
    setError(result.error);
    if (result.problem === "WRONG_PASSWORD") setPassword("");
    // Turned on in another tab: the refresh swaps this for the code screen (the
    // message stays only if it doesn't).
    if (result.problem === "ALREADY_ON") router.refresh();
  };

  const confirm = async (value: string) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await confirmEnrollmentAction({ code: value });
    setBusy(false);
    if (result.success) {
      setPassword("");
      setStep("codes");
      return;
    }
    setError(result.fieldErrors?.code?.[0] ?? result.error);
    if (result.problem === "WRONG_CODE") setCode("");
  };

  if (step === "codes" && setup) {
    return (
      <GlassPanel title="Save your backup codes" className="max-w-xl">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Two-factor is on, and your other devices are signed out. If you lose your phone, each of
          these codes signs you in once. Save them in a password manager or print them: you
          won&apos;t see them again.
        </p>
        <BackupCodes codes={setup.backupCodes} />
        <div className="flex justify-end">
          <Button type="button" size="pill" onClick={onFinish}>
            Done
          </Button>
        </div>
      </GlassPanel>
    );
  }

  if (step === "scan" && setup) {
    return (
      <GlassPanel title="Scan the code" className="max-w-xl">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Open your authenticator app, add an account and scan this code. The app then shows a new
          6-digit code every 30 seconds.
        </p>
        <TotpQr totpUri={setup.totpUri} />
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) void confirm(code);
          }}
        >
          {/* No htmlFor: the six boxes are one group, named by CodeInput's label. */}
          <Field
            label="Enter the code the app shows"
            error={error ? <span role="alert">{error}</span> : null}
          >
            <CodeInput
              value={code}
              onChange={setCode}
              onComplete={(value) => void confirm(value)}
              disabled={busy}
              autoFocus={false}
              label="Enter the code the app shows"
            />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep("intro");
                setSetup(null);
                setError(null);
              }}
              className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50"
            >
              Start over
            </button>
            {/* min-w-28: it keeps its width while the label is a spinner. */}
            <Button
              type="submit"
              size="pill"
              className="min-w-28"
              disabled={busy || code.length !== 6}
            >
              {busy ? <Loader2 className="animate-spin" /> : "Turn on two-factor"}
            </Button>
          </div>
        </form>
      </GlassPanel>
    );
  }

  return (
    <GlassPanel title="Set up two-factor" className="max-w-xl">
      <p className="text-sm leading-relaxed text-muted-foreground">
        Admins confirm it&apos;s them with a 6-digit code from an authenticator app, like Google
        Authenticator, 1Password or Authy, as well as their usual sign-in. It takes about a minute.
      </p>
      {required ? (
        <p className="text-sm font-medium text-foreground">You need it to use the admin.</p>
      ) : null}
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        {hasPassword ? (
          <Field
            label="Your password"
            htmlFor="two-factor-setup-password"
            hint="To confirm it's you."
          >
            <Input
              id="two-factor-setup-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
          </Field>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end">
          <Button
            type="submit"
            size="pill"
            // Keeps its width while the label is a spinner.
            className="min-w-28"
            disabled={busy || (hasPassword && password.length === 0)}
          >
            {busy ? <Loader2 className="animate-spin" /> : "Get started"}
          </Button>
        </div>
      </form>
    </GlassPanel>
  );
}
