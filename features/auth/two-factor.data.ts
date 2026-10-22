import "server-only";

import { notImplemented } from "@/shared/lib/errors";

/**
 * Whether the signed-in admin has two-factor on, and whether this session passed it (rule 13.2).
 */
export async function getMyTwoFactorState(): Promise<{
  enrolled: boolean;
  verifiedThisSession: boolean;
}> {
  throw notImplemented("features/auth/two-factor.data.ts#getMyTwoFactorState");
}

/** The TOTP secret's URI (for the QR code) and the backup codes. */
export async function startEnrollment(): Promise<{ totpUri: string; backupCodes: string[] }> {
  throw notImplemented("features/auth/two-factor.data.ts#startEnrollment");
}

export async function confirmEnrollment(_raw: unknown): Promise<void> {
  throw notImplemented("features/auth/two-factor.data.ts#confirmEnrollment");
}

/** The step-up: a TOTP or backup code stamps this session. */
export async function verifyStepUp(_raw: unknown): Promise<void> {
  throw notImplemented("features/auth/two-factor.data.ts#verifyStepUp");
}
