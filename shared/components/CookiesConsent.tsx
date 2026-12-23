"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/shared/components/ui/button";

type CookieConsent = "accepted" | "declined";

// v2: the old banner's only button stored "accepted" without offering a
// choice, so everyone is asked again.
const CONSENT_KEY = "cookie-consent-v2";
const CONSENT_CHANGE_EVENT = "cookie-consent-change";

/**
 * No banner, no analytics: staff and owner areas, and pages whose URL carries
 * a secret token (the owner's answer link /o/<token>, owner invites, password
 * resets, unsubscribe links, trip proposals, and the payment-success page's
 * checkout session id).
 */
const NO_ANALYTICS_AREAS = [
  "/admin",
  "/brokers",
  "/owner",
  "/owner-invite",
  "/o",
  "/reset-password",
  "/unsubscribe",
  "/bookings/proposal",
  "/bookings/draft",
  "/bookings/payment-success",
];

export function isNoAnalyticsPath(pathname: string) {
  return NO_ANALYTICS_AREAS.some((area) => pathname === area || pathname.startsWith(`${area}/`));
}

// Set only when storage couldn't save the choice, so it holds for this visit.
let choiceThisVisit: CookieConsent | null = null;

function readConsent(): CookieConsent | null {
  if (choiceThisVisit) return choiceThisVisit;
  try {
    const stored = localStorage.getItem(CONSENT_KEY);
    if (stored === "accepted" || stored === "declined") return stored;
  } catch {
    // Storage blocked (private mode, site data off): no choice yet.
  }
  return null;
}

function saveConsent(choice: CookieConsent) {
  try {
    localStorage.setItem(CONSENT_KEY, choice);
    choiceThisVisit = null;
  } catch {
    // Storage blocked: the choice lasts for this visit only.
    choiceThisVisit = choice;
  }
  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
}

/** Forgets the visitor's choice, so the banner asks again (and analytics stop). */
export function resetCookieConsent() {
  choiceThisVisit = null;
  try {
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    // Storage blocked: nothing was saved there.
  }
  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
}

function subscribeToConsent(onChange: () => void) {
  // "storage" fires for other tabs; the custom event for this one.
  window.addEventListener("storage", onChange);
  window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
  };
}

/** The visitor's cookie choice: null until they choose, undefined on the server. */
export function useCookieConsent() {
  return useSyncExternalStore(subscribeToConsent, readConsent, () => undefined);
}

// Accept and Decline share one style so neither is the easier click.
const CHOICE_BUTTON_CLASS =
  "bg-linear-to-r from-primary to-primary/90 hover:from-primary/90 hover:to-primary text-white shadow-lg";

export default function CookiesConsent() {
  // The server snapshot (undefined) hides the banner so it never flashes
  // before hydration.
  const consent = useCookieConsent();
  const pathname = usePathname();

  if (consent !== null || isNoAnalyticsPath(pathname)) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 rounded-tr-2xl rounded-tl-2xl  bg-white/95 backdrop-blur-lg border-t border-primary/10 shadow-2xl z-50">
      <div className="max-w-7xl mx-auto px-4 py-6">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
          {/* Left side - Icon and main content */}
          <div className="flex items-start space-x-4 flex-1">
            <div className="flex-1">
              <h3 className="text-lg font-semibold text-primary mb-2">🍪 Cookie Preferences</h3>
              <p className="text-sm text-gray-600 leading-relaxed">
                We use essential cookies to run the site. If you accept, we also use analytics
                cookies to understand site traffic and improve your experience. Read our{" "}
                <a
                  href="/cookies"
                  className="text-primary hover:text-primary/80 underline font-medium transition-colors"
                >
                  Cookie Policy
                </a>{" "}
                and{" "}
                <a
                  href="/privacy"
                  className="text-primary hover:text-primary/80 underline font-medium transition-colors"
                >
                  Privacy Policy
                </a>{" "}
                for details.
              </p>
            </div>
          </div>

          {/* Right side - Decline and Accept, equal weight */}
          <div className="grid grid-cols-2 gap-3 lg:shrink-0 w-full sm:w-auto">
            <Button
              size="lg"
              onClick={() => saveConsent("declined")}
              className={CHOICE_BUTTON_CLASS}
            >
              Decline
            </Button>
            <Button
              size="lg"
              onClick={() => saveConsent("accepted")}
              className={CHOICE_BUTTON_CLASS}
            >
              Accept
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
