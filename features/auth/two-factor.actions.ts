"use server";

import * as twoFactorDoor from "@/features/auth/two-factor.data";
import type { TwoFactorProblem } from "@/features/auth/two-factor.data";
import { actionError } from "@/shared/lib/utils/action-helpers";

/**
 * The two-factor screen's server actions (features/auth/components/two-factor).
 * A failure says what went wrong (`problem`), so the screen knows whether to
 * ask for a code first, ask for the password again, or wait out a lock.
 */

export type TwoFactorResult<T = undefined> =
  | { success: true; data: T }
  | {
      success: false;
      error: string;
      /** Set when the failure is one the screen handles (TwoFactorError). */
      problem: TwoFactorProblem | null;
      fieldErrors?: Record<string, string[]>;
    };

async function run<T>(fallback: string, call: () => Promise<T>): Promise<TwoFactorResult<T>> {
  try {
    return { success: true, data: await call() };
  } catch (error) {
    const problem = error instanceof twoFactorDoor.TwoFactorError ? error.problem : null;
    const failure = actionError(error, fallback);
    return {
      success: false,
      error: failure.error ?? fallback,
      problem,
      fieldErrors: failure.fieldErrors,
    };
  }
}

export async function startEnrollmentAction(
  raw: unknown
): Promise<TwoFactorResult<{ totpUri: string; backupCodes: string[] }>> {
  return run("Couldn't start two-factor setup.", () => twoFactorDoor.startEnrollment(raw));
}

export async function confirmEnrollmentAction(raw: unknown): Promise<TwoFactorResult> {
  return run("Couldn't turn on two-factor.", async () => {
    await twoFactorDoor.confirmEnrollment(raw);
    return undefined;
  });
}

export async function verifyStepUpAction(raw: unknown): Promise<TwoFactorResult> {
  return run("Couldn't check that code.", async () => {
    await twoFactorDoor.verifyStepUp(raw);
    return undefined;
  });
}

export async function revealTotpUriAction(
  raw: unknown
): Promise<TwoFactorResult<{ totpUri: string }>> {
  return run("Couldn't show the QR code.", () => twoFactorDoor.revealTotpUri(raw));
}

export async function regenerateBackupCodesAction(
  raw: unknown
): Promise<TwoFactorResult<{ backupCodes: string[] }>> {
  return run("Couldn't make new backup codes.", () => twoFactorDoor.regenerateBackupCodes(raw));
}

export async function disableTwoFactorAction(raw: unknown): Promise<TwoFactorResult> {
  return run("Couldn't turn off two-factor.", async () => {
    await twoFactorDoor.disableTwoFactor(raw);
    return undefined;
  });
}
