"use client";

import { resetCookieConsent } from "@/shared/components/CookiesConsent";

/** The footer's "Cookie settings": forgets the choice, so the banner asks again. */
export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" onClick={resetCookieConsent} className={className}>
      Cookie settings
    </button>
  );
}
