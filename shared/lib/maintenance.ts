/**
 * The maintenance switch (docs/APP-STATE.md 16.2): two environment variables,
 * read again on every request.
 * - `MAINTENANCE=1`: deny by default. Every request is answered 503 "back
 *   shortly", except static files and the Stripe webhook (payments already
 *   in flight must still land).
 * - `MAINTENANCE_WEBHOOKS=1`: the Stripe webhook answers 503 too, and Stripe
 *   keeps trying for up to 3 days. It works by itself as well: then only the
 *   Stripe webhook is paused.
 *
 * Who asks: proxy.ts, first, for every path its matcher covers (pages, server
 * actions, most of /api). The routes the matcher skips ask for themselves, as
 * the first thing each method does: /api/auth/*, the three webhooks, and the
 * boat availability and calendar routes. proxy.test.ts fails when a route
 * does neither.
 *
 * Nothing here imports the app, so the proxy and every route can use it.
 */

export interface MaintenanceFlags {
  /** `MAINTENANCE=1` */
  maintenance: boolean;
  /** `MAINTENANCE_WEBHOOKS=1` */
  webhooks: boolean;
}

export type MaintenanceDecision =
  | { refuse: false }
  /** `json` for /api (the phone app and every sender read it), `page` for a person. */
  | { refuse: true; answer: "json" | "page" };

/** In the JSON answer, for code that needs to tell this 503 from any other. */
export const MAINTENANCE_CODE = "MAINTENANCE";

/** Seconds, for Retry-After: when a crawler or the phone app may ask again. */
const RETRY_AFTER_SECONDS = 300;

const STRIPE_WEBHOOK = "/api/webhook/stripe";

/**
 * What a browser fetches without the app running: Next's own files, the three
 * folders in public/, and the files at the site's root (public/ and app/'s
 * icons). A new folder in public/ goes here; maintenance.test.ts checks.
 */
const STATIC_FOLDERS = ["/_next/static/", "/images/", "/icons/", "/clients/"];
const STATIC_FILES = new Set([
  "/_next/image",
  "/favicon.ico",
  "/icon.png",
  "/apple-icon.png",
  "/robots.txt",
  "/sitemap.xml",
]);
/** next-sitemap's parts: /sitemap-0.xml, /sitemap-1.xml… */
const SITEMAP_PART = /^\/sitemap-\d+\.xml$/;

/** The two switches as the environment has them. Only `1` switches one on. */
export function readMaintenanceFlags(
  env: Readonly<Record<string, string | undefined>>
): MaintenanceFlags {
  return {
    maintenance: env.MAINTENANCE?.trim() === "1",
    webhooks: env.MAINTENANCE_WEBHOOKS?.trim() === "1",
  };
}

/** A static file is only ever read: a POST to its path is not one. */
function isStaticFile(pathname: string, method: string): boolean {
  if (method !== "GET" && method !== "HEAD") return false;
  return (
    STATIC_FILES.has(pathname) ||
    SITEMAP_PART.test(pathname) ||
    STATIC_FOLDERS.some((folder) => pathname.startsWith(folder))
  );
}

/**
 * Whether this request is refused, and with which answer. Pure: the path
 * (no query), the method and the two switches in, the decision out.
 */
export function decideMaintenance(
  pathname: string,
  method: string,
  flags: MaintenanceFlags
): MaintenanceDecision {
  // The Stripe webhook has its own switch, and only that one closes it.
  if (pathname === STRIPE_WEBHOOK) {
    return flags.webhooks ? { refuse: true, answer: "json" } : { refuse: false };
  }
  if (!flags.maintenance) return { refuse: false };
  if (isStaticFile(pathname, method.toUpperCase())) return { refuse: false };
  const isApi = pathname === "/api" || pathname.startsWith("/api/");
  return { refuse: true, answer: isApi ? "json" : "page" };
}

const MESSAGE = "KOS Yachts is down for a short while. Please try again in a few minutes.";

/** Self-contained: no stylesheet, script, font or image to fetch. */
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Back shortly | KOS Yachts</title>
<style>
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #fff; color: #222; font-family: system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
main { max-width: 28rem; padding: 2rem; text-align: center; }
.brand { margin: 0 0 1.5rem; font-size: 0.875rem; font-weight: 600; letter-spacing: 0.08em; color: #27445c; }
h1 { margin: 0 0 0.75rem; font-size: 1.75rem; font-weight: 600; }
p { margin: 0; line-height: 1.6; }
</style>
</head>
<body>
<main>
<p class="brand">KOS Yachts</p>
<h1>Back shortly</h1>
<p>We're working on the site. Please try again in a few minutes.</p>
</main>
</body>
</html>
`;

/**
 * The 503 for this request while a switch refuses it, or null to carry on.
 * The proxy and each route it can't see call this before anything else:
 *
 *   const down = maintenanceResponse(request);
 *   if (down) return down;
 */
export function maintenanceResponse(request: Request): Response | null {
  const decision = decideMaintenance(
    new URL(request.url).pathname,
    request.method,
    // Read here, per request, never kept in a module constant.
    readMaintenanceFlags(process.env)
  );
  if (!decision.refuse) return null;

  const headers = { "Retry-After": String(RETRY_AFTER_SECONDS), "Cache-Control": "no-store" };
  if (decision.answer === "json") {
    // The API's error shape (success, error), plus the code.
    return Response.json(
      { success: false, error: MESSAGE, code: MAINTENANCE_CODE },
      { status: 503, headers }
    );
  }
  return new Response(request.method === "HEAD" ? null : PAGE, {
    status: 503,
    headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
  });
}
