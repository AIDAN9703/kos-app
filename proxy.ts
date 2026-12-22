import { getSessionCookie } from "better-auth/cookies";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { staffHomeHref } from "@/features/auth/landing";
import { auth } from "@/shared/lib/auth/auth";
import { maintenanceResponse } from "@/shared/lib/maintenance";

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
 * - /bookings/<boatId>/details: the boat's booking page, which signs the
 *   guest up (or in) on the page itself, as its last step.
 * Every other /bookings path needs a session.
 */
const PUBLIC_BOOKING_PATHS = ["/bookings/proposal/", "/bookings/draft/"];
const PUBLIC_BOOKING_PAGES = ["/bookings/payment-success"];
const PUBLIC_BOAT_BOOKING_PAGE = /^\/bookings\/[^/]+\/details\/?$/;

function isPublicGuestBookingPath(pathname: string): boolean {
  return (
    PUBLIC_BOOKING_PATHS.some((prefix) => pathname.startsWith(prefix)) ||
    PUBLIC_BOOKING_PAGES.some((page) => pathname === page || pathname === `${page}/`) ||
    PUBLIC_BOAT_BOOKING_PAGE.test(pathname)
  );
}

export default async function proxy(req: NextRequest) {
  // The maintenance switch comes first: no session read, no redirect. The
  // routes the matcher below skips ask it themselves (shared/lib/maintenance.ts).
  const down = maintenanceResponse(req);
  if (down) return down;

  const { pathname } = req.nextUrl;
  const hasSessionCookie = Boolean(getSessionCookie(req));

  // Admin pages are the staff's (portal:admin, isStaff: admins, super admins,
  // Operations, Finance, Marketing). The admin API is open to staff and brokers; each route then checks
  // its own permission. Brokers reach two things: the boat picker, to price
  // deals, and the bell's Needs you (/api/admin/notifications), which shows
  // them only their own rows.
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
      ? session.user.isStaff || session.user.isBroker
      : session.user.isStaff;
    if (!allowed) {
      return isAdminApi
        ? NextResponse.json({ error: "Admin access required" }, { status: 403 })
        : NextResponse.redirect(new URL("/403", req.url));
    }
    // The admin's front door is the Dashboard; a role whose work starts elsewhere
    // (Marketing: Marketing > Campaigns) is sent to its own first page (staffHomeHref,
    // as signing in does).
    if (pathname === "/admin") {
      const home = staffHomeHref(session.user.roles);
      if (home !== pathname) return NextResponse.redirect(new URL(home, req.url));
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
    // For the maintenance switch. Next runs a server action for a POST to any
    // address that has no route of its own (/robots.txt-x, /api/auth-x), so
    // one sent to an address the pattern above skips would never be asked.
    // A server action carries this header, or (a form sent with JavaScript
    // off) this content type; with either, the proxy runs whatever the path.
    { source: "/:path*", has: [{ type: "header", key: "next-action" }] },
    {
      source: "/:path*",
      has: [{ type: "header", key: "content-type", value: "multipart/form-data.*" }],
    },
  ],
};
