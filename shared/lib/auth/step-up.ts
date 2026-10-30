/**
 * How long a passed admin two-factor step-up counts (rule 13.2, ARCHITECTURE
 * section 9). The session's stamp (session.twoFactorVerifiedAt) would
 * otherwise last as long as the session, and sessions roll forward while
 * they're used, so one code could cover a device for months. After this
 * many hours the admin sees the code screen again, and a right code stamps
 * the session anew. One rule for auth-utils (pages and the data layer),
 * proxy.ts and the two-factor screen. Pure.
 */
export const ADMIN_STEP_UP_HOURS = 12;

/** Whether a step-up stamped at `verifiedAt` still counts at `now`. No stamp, or one that isn't a time, never does. */
export function stepUpStillValid(
  verifiedAt: Date | string | null | undefined,
  now: Date = new Date()
): boolean {
  if (!verifiedAt) return false;
  const age = now.getTime() - new Date(verifiedAt).getTime();
  return Number.isFinite(age) && age <= ADMIN_STEP_UP_HOURS * 3_600_000;
}
