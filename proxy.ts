import { getSessionCookie } from "better-auth/cookies";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/shared/lib/auth/auth";
import {
  isStaticFile,
  maintenanceJson,
  maintenanceOn,
  maintenancePage,
} from "@/shared/lib/maintenance";

/**
 * Route gate. Signed-in-only areas get a cheap "is there a session cookie"
 * check (no database). Admin areas get a real session + role check. Pages and
 * actions still verify for themselves through shared/lib/utils/auth-utils.ts;
 * this only saves a round trip for people who obviously aren't allowed.
 */

function redirectToSignIn(req: NextRequest) {
  const signInUrl = new URL("/sign-in", req.url);
  signInUrl.searchParams.set("callbackUrl", callbackUrlFromRequest(req));
  return NextResponse.redirect(signInUrl);
}

/** Full path + query for safe return after sign-in (preserves booking nuqs, etc.). */
function callbackUrlFromRequest(req: NextRequest): string {
  const { pathname, search } = req.nextUrl;
  return `${pathname}${search || ""}`;
}

/**
 * Guest-accessible routes under /bookings (checkout before sign-in; modal auth on details page).
 * All other /bookings/* paths still require a session.
 */
function isPublicGuestBookingPath(pathname: string): boolean {
  // /bookings/:boatId/details — charter checkout (query string has dates / tier)
  if (/^\/bookings\/[^/]+\/details$/.test(pathname)) return true;
  // /bookings/:boatId/inquiry — non-instant boats redirect guests HERE from
  // /details; without this the whole public boat-lead funnel dead-ends at sign-in.
  if (/^\/bookings\/[^/]+\/inquiry$/.test(pathname)) return true;
  // Public proposal links (and the pre-2026-09 /draft/ address, which redirects)
  if (pathname.startsWith("/bookings/proposal/")) return true;
  if (pathname.startsWith("/bookings/draft/")) return true;
  // Stripe return URL
  if (pathname.startsWith("/bookings/payment-success")) return true;
  return false;
}

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // The maintenance switch comes before everything else: no session lookup,
  // no redirect. Only static files pass.
  if (maintenanceOn()) {
    if (isStaticFile(req.method, pathname)) return NextResponse.next();
    return pathname.startsWith("/api/") ? maintenanceJson() : maintenancePage();
  }

  const hasSessionCookie = Boolean(getSessionCookie(req));

  // Admin pages are admins only. The admin API is open to staff (admins and
  // brokers); each route then checks its own permission (brokers may read
  // boats to price deals, nothing else).
  const isAdminPage = pathname === "/admin" || pathname.startsWith("/admin/");
  const isAdminApi = pathname.startsWith("/api/admin/");
  if (isAdminPage || isAdminApi) {
    const session = hasSessionCookie ? await auth.api.getSession({ headers: req.headers }) : null;
    if (!session) {
      return isAdminApi
        ? NextResponse.json({ error: "Authentication required" }, { status: 401 })
        : redirectToSignIn(req);
    }
    const allowed = isAdminApi ? session.user.isAdmin || session.user.isBroker : session.user.isAdmin;
    if (!allowed) {
      return isAdminApi
        ? NextResponse.json({ error: "Admin access required" }, { status: 403 })
        : NextResponse.redirect(new URL("/403", req.url));
    }
    return NextResponse.next();
  }

  // Signed-in areas (role checks happen in each layout): profile, owner and broker portals,
  // and an owner's listing in progress (/list-your-boat/<id>/…; the landing page and
  // the first step, /list-your-boat/start, are public)
  const signedInArea =
    ["/profile", "/owner", "/brokers"].some(
      (area) => pathname === area || pathname.startsWith(`${area}/`)
    ) ||
    (pathname.startsWith("/list-your-boat/") && !pathname.startsWith("/list-your-boat/start"));
  if (signedInArea) {
    if (!hasSessionCookie) return redirectToSignIn(req);
  }

  // Bookings — require auth except guest checkout / public booking URLs
  if (pathname.startsWith("/bookings")) {
    if (!hasSessionCookie && !isPublicGuestBookingPath(pathname)) return redirectToSignIn(req);
  }

  // Protect upload API
  if (pathname.startsWith("/api/upload")) {
    if (!hasSessionCookie) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|api/webhook|api/auth|api/boats/[^/]+/availability|api/boats/[^/]+/calendar).*)",
  ],
};
