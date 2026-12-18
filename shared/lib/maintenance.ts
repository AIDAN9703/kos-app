import { NextResponse } from "next/server";

/**
 * The maintenance switch: two environment variables, read on every request.
 *
 * MAINTENANCE=1           Every request is answered 503 "back shortly", except
 *                         static files and the Stripe webhook (payments already
 *                         in flight must still land).
 * MAINTENANCE_WEBHOOKS=1  The Stripe webhook answers 503 as well. Stripe keeps
 *                         retrying for up to 3 days.
 *
 * proxy.ts refuses everything its matcher covers. The routes the matcher skips
 * check for themselves, first thing: /api/auth/*, /api/webhook/resend,
 * /api/webhook/stripe, /api/boats/[id]/availability and /api/boats/[id]/calendar.
 *
 * With both unset nothing here does anything.
 */

export function maintenanceOn(): boolean {
  return process.env.MAINTENANCE === "1";
}

export function stripeWebhookPaused(): boolean {
  return process.env.MAINTENANCE_WEBHOOKS === "1";
}

/**
 * Static files the proxy does see: the folders in public/ and the app icons.
 * (Its matcher already skips _next/static, the favicon, robots.txt and
 * sitemap.xml.) Reads only, so a POST to one of these paths is still refused.
 */
const STATIC_FILE =
  /^\/(?:clients|icons|images)\/|^\/(?:sitemap-0\.xml|icon\.png|apple-icon\.png)$/;

export function isStaticFile(method: string, pathname: string): boolean {
  return (method === "GET" || method === "HEAD") && STATIC_FILE.test(pathname);
}

const MESSAGE = "We're making some updates. Back shortly.";

/** Never cached, and a hint (in seconds) for crawlers to come back. */
const HEADERS = { "Retry-After": "600", "Cache-Control": "no-store" };

/** Nothing to fetch: no scripts, stylesheets, fonts or images. */
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>KOS Yachts</title>
</head>
<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#27445c;color:#f8fafc;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;text-align:center">
<main style="padding:24px">
<h1 style="margin:0 0 12px;font-size:28px;font-weight:600">KOS Yachts</h1>
<p style="margin:0;font-size:17px;line-height:1.5">${MESSAGE}</p>
</main>
</body>
</html>
`;

/** The 503 for /api/* (the error shape of apiError in utils/api-helpers.ts). */
export function maintenanceJson() {
  return NextResponse.json({ success: false, error: MESSAGE }, { status: 503, headers: HEADERS });
}

/** The 503 for everything else: the "back shortly" page. */
export function maintenancePage() {
  return new NextResponse(PAGE, {
    status: 503,
    headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" },
  });
}
