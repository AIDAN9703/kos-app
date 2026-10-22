"use client";

import { useEffect } from "react";
import Script from "next/script";
import { usePathname } from "next/navigation";
import { isNoAnalyticsPath, useCookieConsent } from "@/shared/components/CookiesConsent";

// Once injected, the scripts can't be taken back out of the page.
let analyticsInjected = false;

/**
 * Google Tag Manager and GA4, only after the visitor accepts cookies (rule
 * 14.3) and never on no-analytics pages (staff and owner areas, token links).
 * Accepting loads them right away.
 */
export default function ConsentedAnalytics() {
  const consent = useCookieConsent();
  const pathname = usePathname();
  const load = consent === "accepted" && !isNoAnalyticsPath(pathname);

  // Next pushes the new URL to history (which GA4 counts as a page view)
  // before effects run, so GA4 is switched off here in render, ahead of the
  // reload below.
  if (analyticsInjected) {
    // eslint-disable-next-line react-hooks/immutability -- an effect runs too late; this write is idempotent
    (window as unknown as Record<string, boolean>)["ga-disable-G-NQ8VSCWB85"] = !load;
  }

  useEffect(() => {
    if (load) analyticsInjected = true;
    // A client-side move into a no-analytics page (say, sign-in then /admin)
    // or a withdrawn choice would keep the scripts tracking, so the page
    // starts fresh without them.
    else if (analyticsInjected) window.location.reload();
  }, [load]);

  if (!load) return null;

  return (
    <>
      {/* Google Tag Manager */}
      <Script
        id="google-tag-manager"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-PQTQNKBB');`,
        }}
      />
      {/* Google tag (gtag.js) */}
      <Script
        src="https://www.googletagmanager.com/gtag/js?id=G-NQ8VSCWB85"
        strategy="afterInteractive"
      />
      <Script
        id="google-analytics"
        strategy="afterInteractive"
        dangerouslySetInnerHTML={{
          __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', 'G-NQ8VSCWB85');`,
        }}
      />
    </>
  );
}
