import { getSessionCookie } from "better-auth/cookies";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { auth } from "@/shared/lib/auth/auth";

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
 * The /bookings pages a guest reaches without a session. Each one resolves
 * what it was given, then sends the guest to sign in on the way to their trip
 * (/profile/trips/<id>), so the page itself must load first:
 * - /bookings/proposal/<token> and /bookings/draft/<token>: the old quote
 *   links (legacy_quote_link → the trip).
 * - /bookings/payment-success?session_id=…: the old Stripe return address,
 *   for checkouts started before the trip page took over (?paid= there).
 * - /bookings/<boatId>/details and /bookings/<boatId>/inquiry: the boat's
 *   booking and question pages, which sign the guest in on the page itself.
 *   Drop these two once those pages are gone.
 * Every other /bookings path needs a session.
 */
const PUBLIC_BOOKING_PATHS = ["/bookings/proposal/", "/bookings/draft/"];
const PUBLIC_BOOKING_PAGES = ["/bookings/payment-success"];
const PUBLIC_BOAT_BOOKING_PAGE = /^\/bookings\/[^/]+\/(details|inquiry)\/?$/;

function isPublicGuestBookingPath(pathname: string): boolean {
  return (
    PUBLIC_BOOKING_PATHS.some((prefix) => pathname.startsWith(prefix)) ||
    PUBLIC_BOOKING_PAGES.some((page) => pathname === page || pathname === `${page}/`) ||
    PUBLIC_BOAT_BOOKING_PAGE.test(pathname)
  );
}

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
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
    const allowed = isAdminApi
      ? session.user.isAdmin || session.user.isBroker
      : session.user.isAdmin;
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

  // Bookings: a session, except the public links above.
  if (pathname === "/bookings" || pathname.startsWith("/bookings/")) {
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
