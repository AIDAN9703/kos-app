import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
// Next's own per-request store. It's the one place a layout can learn the
// path it's rendering for (see currentRequestPath).
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";

import { auth } from "@/shared/lib/auth/auth";
import { AccessDenied } from "@/shared/lib/errors";
import { rolesCan, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { stepUpStillValid } from "@/shared/lib/auth/step-up";

/**
 * The only way server code asks "who is signed in, and may they do this?".
 *
 * - Data layer (*.data.ts): assertSignedIn / assertCan throw AccessDenied.
 *   Every read and write that pages, routes and actions use goes through one.
 * - Pages and layouts: requireAuth / requireAdmin / requireBrokerPortal /
 *   requireOwner / requireCaptain (redirect when not allowed).
 *
 * proxy.ts only does a quick "is there a session cookie" redirect; the real
 * check is always one of these.
 *
 * Admin two-factor (rule 13.2, ARCHITECTURE section 9). With
 * REQUIRE_ADMIN_2FA=1 (production), an admin's admin role counts only while
 * this session has passed a TOTP or backup code in the last
 * ADMIN_STEP_UP_HOURS (session.twoFactorVerifiedAt, stamped by auth.ts;
 * shared/lib/auth/step-up.ts). Until then, and again once it's older:
 * - requireAdmin sends them to /admin/two-factor, to set it up or enter a code,
 *   and so does assertCan while a page renders (client-side navigations
 *   don't run the admin layout again);
 * - the data layer sees them with their other roles only, so a statement only
 *   the admin role grants is refused with StepUpRequired, and nothing an
 *   admin may do leaks through a check that brokers pass too (view-all,
 *   staffActor's roles). A password sign-in of an enrolled admin is stamped at
 *   its challenge; Google and code sign-ins meet the step-up here.
 */

export type { SessionUser };

export interface AppSession {
  user: SessionUser;
  session: {
    id: string;
    expiresAt: Date;
    impersonatedBy?: string | null;
    /** When this session last passed a two-factor code (auth.ts stamps it). */
    twoFactorVerifiedAt?: Date | null;
  };
}

/** Where an admin sets up two-factor, or enters a code for this session. */
export const TWO_FACTOR_PATH = "/admin/two-factor";

/**
 * The request's headers for a Better Auth call, with the Cookie header as
 * this request sees its cookies now. After a server action replaces the
 * session cookie (turning two-factor on or off signs the device in again),
 * Next re-renders the page with cookies() updated but headers() still
 * carrying the old Cookie header, whose session is gone.
 */
export async function authRequestHeaders(): Promise<Headers> {
  const [requestHeaders, jar] = await Promise.all([headers(), cookies()]);
  const result = new Headers(requestHeaders);
  // Values come back decoded; Better Auth reads them URI-encoded, as it writes them.
  const cookie = jar
    .getAll()
    .filter(({ value }) => value !== "")
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join("; ");
  if (cookie) result.set("cookie", cookie);
  else result.delete("cookie");
  return result;
}

/** The current session, or null. Read once per request. */
export const getSession = cache(async (): Promise<AppSession | null> => {
  const result = await auth.api.getSession({ headers: await authRequestHeaders() });
  if (!result) return null;
  const { id, expiresAt, impersonatedBy, twoFactorVerifiedAt } = result.session;
  return {
    user: result.user,
    session: { id, expiresAt, impersonatedBy, twoFactorVerifiedAt: twoFactorVerifiedAt ?? null },
  };
});

export function hasRole(user: SessionUser, role: Role): boolean {
  return user.roles.includes(role);
}

/** May this person do it? e.g. can(user, { trip: ["view-all"] }). */
export function can(user: SessionUser, request: PermissionRequest): boolean {
  return rolesCan(user.roles, request);
}

// ============================================================================
// ADMIN TWO-FACTOR STEP-UP
// ============================================================================

/** Whether admins must pass two-factor before their admin role counts (on in production). */
export function adminStepUpEnforced(): boolean {
  return process.env.REQUIRE_ADMIN_2FA === "1";
}

/** What an admin still owes this session: set two-factor up, or enter a code. */
export type AdminStepUp = "enroll" | "verify";

/**
 * The step this session's admin still owes before the admin role counts, or
 * null (none, or not an admin). A code passed more than ADMIN_STEP_UP_HOURS
 * ago is owed again ("verify").
 */
export function pendingAdminStepUp(
  session: AppSession,
  now: Date = new Date()
): AdminStepUp | null {
  if (!session.user.isAdmin || !adminStepUpEnforced()) return null;
  if (!session.user.twoFactorEnabled) return "enroll";
  return stepUpStillValid(session.session.twoFactorVerifiedAt, now) ? null : "verify";
}

/** Refused because only the admin role allows it, and this session hasn't passed two-factor yet (403). */
export class StepUpRequired extends AccessDenied {
  constructor(readonly step: AdminStepUp) {
    super(
      step === "enroll"
        ? "Set up two-factor sign-in to use the admin."
        : "Enter a code from your authenticator app to use the admin.",
      403
    );
    this.name = "StepUpRequired";
  }
}

/**
 * The person as the data layer sees them: while an admin's step-up is
 * pending, they hold only their other roles (a broker who is also an admin
 * keeps the broker's).
 */
function dataLayerUser(session: AppSession): SessionUser {
  if (!pendingAdminStepUp(session)) return session.user;
  const others = session.user.roles.filter((role) => role !== "admin");
  return { ...session.user, roles: others.length > 0 ? others : ["customer"], isAdmin: false };
}

/**
 * The path (with its query) this request renders, from Next's request store,
 * or null when there isn't one. Layouts aren't given their path, and the
 * admin layout runs for /admin/two-factor too, so without it requireAdmin
 * couldn't tell that page from the others and would redirect it to itself.
 */
function currentRequestPath(): string | null {
  const store = workUnitAsyncStorage.getStore();
  if (!store || store.type !== "request") return null;
  const search = new URLSearchParams(store.url.search);
  search.delete("_rsc"); // the router's cache-busting parameter
  const query = search.toString();
  return `${store.url.pathname}${query ? `?${query}` : ""}`;
}

/**
 * Whether this request is rendering a page or layout: not a server action,
 * a route handler or after(), whose callers expect StepUpRequired back.
 */
function renderingPage(): boolean {
  const store = workUnitAsyncStorage.getStore();
  return store?.type === "request" && store.phase === "render";
}

/** /admin/two-factor, coming back to `path` afterwards. */
function twoFactorHref(path: string): string {
  return `${TWO_FACTOR_PATH}?callbackUrl=${encodeURIComponent(path)}`;
}

/**
 * Pages: send an admin whose step-up is pending to /admin/two-factor, then
 * back. When the path can't be known it doesn't redirect, so it can never
 * loop; the data layer still refuses what needs the admin role.
 */
function redirectToStepUp(session: AppSession): void {
  if (!pendingAdminStepUp(session)) return;
  const path = currentRequestPath();
  if (path === null) {
    // Next's request store moved (an upgrade?): admins now see errors, not the code screen.
    console.error(
      `Admin two-factor: no request path, so no redirect to ${TWO_FACTOR_PATH} (auth-utils currentRequestPath).`
    );
    return;
  }
  const pathname = path.split("?", 1)[0].replace(/\/$/, "");
  if (pathname === TWO_FACTOR_PATH) return;
  redirect(twoFactorHref(path));
}

// ============================================================================
// DATA LAYER
// ============================================================================

/**
 * Data layer: the signed-in person, or AccessDenied (401) with this message.
 * An admin whose step-up is pending comes back with their other roles only.
 */
export async function assertSignedIn(message = "Not authenticated"): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new AccessDenied(message, 401);
  return dataLayerUser(session);
}

/**
 * Data layer: a signed-in person allowed to do this, or AccessDenied. When
 * only their admin role would allow it and this session hasn't passed
 * two-factor yet, StepUpRequired (403); while a page renders, a redirect to
 * /admin/two-factor instead. A client-side navigation between admin pages
 * doesn't run the admin layout (requireAdmin) again, but it does run the
 * page's own reads, which come through here.
 */
export async function assertCan(request: PermissionRequest): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new AccessDenied("Not authenticated", 401);
  const user = dataLayerUser(session);
  if (can(user, request)) return user;
  const step = pendingAdminStepUp(session);
  if (step && can(session.user, request)) {
    if (renderingPage()) redirectToStepUp(session);
    throw new StepUpRequired(step);
  }
  throw new AccessDenied();
}

// ============================================================================
// PAGES AND LAYOUTS
// ============================================================================

/**
 * Pages: the signed-in session, or a redirect to sign-in that comes back to
 * this page. The proxy only checks that a session cookie exists, so a stale
 * one (signed out elsewhere, a password reset) gets here on /owner, /brokers
 * or /list-your-boat, and would otherwise lose the way back.
 */
export async function requireAuth(): Promise<AppSession> {
  const session = await getSession();
  if (!session) {
    const path = currentRequestPath();
    redirect(path ? `/sign-in?callbackUrl=${encodeURIComponent(path)}` : "/sign-in");
  }
  return session;
}

/**
 * Admin pages. An admin who still owes the two-factor step-up goes to
 * /admin/two-factor first (that page itself renders).
 */
export async function requireAdmin(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isAdmin) redirect("/403");
  redirectToStepUp(session);
  return session;
}

/**
 * The broker portal (/brokers). Admins may open it too; one who isn't also a
 * broker passes the two-factor step-up first.
 */
export async function requireBrokerPortal(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isBroker && !session.user.isAdmin) redirect("/profile");
  if (!session.user.isBroker) redirectToStepUp(session);
  return session;
}

/** The /owner portal. */
export async function requireOwner(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isOwner) redirect("/profile");
  return session;
}

/** Captain pages (e.g. /profile/captain). */
export async function requireCaptain(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isCaptain) redirect("/profile");
  return session;
}
