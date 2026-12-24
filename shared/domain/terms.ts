/**
 * The Terms of Service a guest agrees to when they book or first pay: the
 * effective date /terms-of-service shows, stored with the acceptance
 * (trip.terms_version). Change it in the same change as the terms page. A
 * trip keeps the terms it was agreed under; the guest isn't asked again.
 */
export const TERMS_VERSION = "2026-12-24";

/** The effective date /privacy shows. Change it in the same change as that page's words. */
export const PRIVACY_VERSION = "2026-12-23";

/** "5/22/25", as the terms page says it. */
export function termsEffectiveLabel(version: string = TERMS_VERSION): string {
  const [y, m, d] = version.split("-").map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
}
