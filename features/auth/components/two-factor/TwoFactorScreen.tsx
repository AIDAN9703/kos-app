"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import type { TwoFactorState } from "@/features/auth/two-factor.data";
import { GlassPanel } from "@/shared/admin/components/glass";
import { signOutAndGoHome } from "@/shared/lib/auth/auth-client";
import { EnrollTwoFactor } from "./EnrollTwoFactor";
import { ManageTwoFactor } from "./ManageTwoFactor";
import { StepUpForm } from "./StepUpForm";

/**
 * /admin/two-factor (rule 13.2): set two-factor up, enter this session's
 * code, or manage it once both are done. `next` is the admin page the
 * person was on their way to (requireAdmin's callbackUrl), already checked
 * to be a same-site admin path.
 *
 * The page re-renders under it when a change signs the device in again
 * (turning it on or off), so setup keeps its own place until Done. Each
 * step is one panel at a reading width (max-w-xl), under the page's title.
 */
export function TwoFactorScreen({
  state,
  required,
  email,
  next,
}: {
  state: TwoFactorState;
  required: boolean;
  email: string;
  next: string | null;
}) {
  const router = useRouter();
  const [enrolling, setEnrolling] = useState(false);
  // Already checked in another tab: carry straight on.
  const [leaveOnArrival] = useState(state.verifiedThisSession && next !== null);

  useEffect(() => {
    if (leaveOnArrival && next) router.replace(next);
  }, [leaveOnArrival, next, router]);

  const carryOn = () => {
    if (next) router.replace(next);
    else router.refresh();
  };

  if (!state.enrolled || enrolling) {
    return (
      <EnrollTwoFactor
        required={required}
        hasPassword={state.hasPassword}
        onStart={() => setEnrolling(true)}
        onFinish={() => {
          setEnrolling(false);
          carryOn();
        }}
      />
    );
  }

  if (!state.verifiedThisSession) {
    return (
      <GlassPanel title="Enter your code" className="max-w-xl">
        <p className="text-sm leading-relaxed text-muted-foreground">
          Open your authenticator app and enter the 6-digit code for KOS Yachts.
          {required ? " Admins enter a code when they sign in, and again every 12 hours." : null}
        </p>
        <StepUpForm onVerified={carryOn} />
        <div className="space-y-1.5 border-t border-border pt-4 text-xs text-muted-foreground">
          <p>
            Signed in as {email}.{" "}
            <button
              type="button"
              onClick={() => void signOutAndGoHome()}
              className="font-medium text-foreground underline-offset-4 hover:underline"
            >
              Sign out
            </button>
          </p>
          <p>
            Lost your phone and your backup codes? Ask the developer to reset two-factor for your
            account.
          </p>
        </div>
      </GlassPanel>
    );
  }

  return <ManageTwoFactor required={required} hasPassword={state.hasPassword} />;
}
