/**
 * What every account KOS works with must have: a full name the crew can use
 * and a phone number to reach them on. One rule, read by the step after
 * sign-in (afterSignInPath), the booking page and the save itself
 * (finishMyDetails). The number is the one they gave, proven or not; only
 * signing in by text needs a proven one.
 */

export interface AccountDetails {
  firstName: string | null;
  lastName: string | null;
  phoneNumber: string | null;
}

/** What an account still lacks. */
export interface MissingDetails {
  name: boolean;
  phone: boolean;
}

/** What the account still lacks, or null when it has a full name and a phone number. */
export function missingDetails(account: AccountDetails): MissingDetails | null {
  const name = !account.firstName?.trim() || !account.lastName?.trim();
  const phone = !account.phoneNumber?.trim();
  return name || phone ? { name, phone } : null;
}
