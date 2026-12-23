/**
 * "Check with Resend": a one-time pass over the contacts in Resend's Everyone
 * segment that records, as KOS's own, every unsubscribe Resend has that KOS
 * missed (a webhook that never arrived). Pure and client-safe.
 */

/** What one call of the check did. The page calls again with `next` until it is null. */
export interface UnsubscribeCheckResult {
  /** Contacts read from Resend in this call (outside production, only test addresses). */
  checked: number;
  /** Subscribed in KOS, unsubscribed in Resend: recorded as unsubscribed now. */
  newlyUnsubscribed: number;
  /** Where the next call carries on, or null when every contact has been read. */
  next: string | null;
  /** Why it stopped early (a rate limit, an outage): the next call carries on from `next`. */
  error: string | null;
}

export interface ResendContactSeen {
  id: string;
  email: string;
  unsubscribed: boolean;
}

/**
 * Of one page of Resend contacts, the ones this deployment looks at and,
 * among them, the unsubscribed ones (addresses lower-cased). `testDomain`:
 * outside production only those addresses count, as in the sync.
 */
export function unsubscribedInScope(
  contacts: readonly ResendContactSeen[],
  testDomain: string | null
): { inScope: number; unsubscribed: ResendContactSeen[] } {
  const seen = contacts
    .map((c) => ({ ...c, email: c.email.trim().toLowerCase() }))
    .filter((c) => c.email && (testDomain === null || c.email.endsWith(testDomain)));
  return { inScope: seen.length, unsubscribed: seen.filter((c) => c.unsubscribed) };
}
