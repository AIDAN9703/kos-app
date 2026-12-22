import "server-only";

import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
// Next's own per-request store. It's the one place a layout can learn the
// path it's rendering for (see currentRequestUrl).
import { workUnitAsyncStorage } from "next/dist/server/app-render/work-unit-async-storage.external";

import { wrongDoorPath } from "@/features/auth/landing";
import { auth } from "@/shared/lib/auth/auth";
import { ADMIN_NOT_FOR_ROLE_HREF } from "@/shared/lib/constants/navigation-data";
import { AccessDenied } from "@/shared/lib/errors";
import { rolesCan, type PermissionRequest, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";

/**
 * The only way server code asks "who is signed in, and may they do this?".
 *
 * - Data layer (*.data.ts): assertSignedIn / assertCan throw AccessDenied.
 *   Every read and write that pages, routes and actions use goes through one.
 * - Pages and layouts: requireAuth / requireStaffPortal / requirePage /
 *   requireBrokerPortal / requireCaptain (redirect when not allowed).
 *
 * proxy.ts only saves a round trip (a session cookie check, and the staff
 * portal on /admin); the real check is always one of these.
 */

export type { SessionUser };

export interface AppSession {
  user: SessionUser;
  session: {
    id: string;
    expiresAt: Date;
    impersonatedBy?: string | null;
  };
}

/**
 * The request's headers for a Better Auth call, with the Cookie header as
 * this request sees its cookies now. After a server action replaces the
 * session cookie (changing the password signs the device in again), Next
 * re-renders the page with cookies() updated but headers() still carrying
 * the old Cookie header, whose session is gone.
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
  const { id, expiresAt, impersonatedBy } = result.session;
  return { user: result.user, session: { id, expiresAt, impersonatedBy } };
});

export function hasRole(user: SessionUser, role: Role): boolean {
  return user.roles.includes(role);
}

/** May this person do it? e.g. can(user, { trip: ["view-all"] }). */
export function can(user: SessionUser, request: PermissionRequest): boolean {
  return rolesCan(user.roles, request);
}

/** The address this request renders, from Next's request store, or null when there isn't one. */
function currentRequestUrl(): { pathname: string; search: string } | null {
  const store = workUnitAsyncStorage.getStore();
  return store?.type === "request" ? store.url : null;
}

/**
 * The path (with its query) this request renders, or null. Layouts aren't
 * given their path, so without it requireAuth couldn't send someone to sign
 * in and back.
 */
function currentRequestPath(): string | null {
  const url = currentRequestUrl();
  if (!url) return null;
  const search = new URLSearchParams(url.search);
  search.delete("_rsc"); // the router's cache-busting parameter
  const query = search.toString();
  return `${url.pathname}${query ? `?${query}` : ""}`;
}

/**
 * One ?name= of the page this request renders, or null. Layouts aren't given
 * their search params: the (auth) layout reads ?callbackUrl= with this.
 */
export function currentRequestParam(name: string): string | null {
  const url = currentRequestUrl();
  return url ? new URLSearchParams(url.search).get(name) : null;
}

// ============================================================================
// DATA LAYER
// ============================================================================

/** Data layer: the signed-in person, or AccessDenied (401) with this message. */
export async function assertSignedIn(message = "Not authenticated"): Promise<SessionUser> {
  const session = await getSession();
  if (!session) throw new AccessDenied(message, 401);
  return session.user;
}

/** Data layer: a signed-in person allowed to do this, or AccessDenied. */
export async function assertCan(request: PermissionRequest): Promise<SessionUser> {
  const user = await assertSignedIn();
  if (!can(user, request)) throw new AccessDenied();
  return user;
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
 * The admin portal (/admin): staff, who hold portal:admin (isStaff). Anyone
 * else gets the 403 page. What each page shows is its doors' business, and
 * a page whose whole purpose their role lacks says so (requirePage).
 */
export async function requireStaffPortal(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isStaff) redirect("/403");
  return session;
}

/**
 * True when this person may do at least one of `anyOf` (a page's main
 * doors). Nothing asked for: true. Pure, for requirePage and its tests.
 */
export function mayOpenPage(user: SessionUser, anyOf: readonly PermissionRequest[]): boolean {
  return anyOf.length === 0 || anyOf.some((request) => can(user, request));
}

/**
 * An admin page whose whole purpose needs a permission (Money, Settings,
 * Campaigns, Blog…): staff whose role holds none of `anyOf` (the permission
 * the page's main door asks) are sent to one plain "not for your role" page
 * in the admin's own look, instead of the page failing on its door. A
 * courtesy, not the protection: the doors still check for themselves.
 */
export async function requirePage(...anyOf: PermissionRequest[]): Promise<AppSession> {
  const session = await requireStaffPortal();
  if (!mayOpenPage(session.user, anyOf)) redirect(ADMIN_NOT_FOR_ROLE_HREF);
  return session;
}

/**
 * The broker portal (/brokers): brokers, and staff whose role sees trips
 * (trip:view), to see what a broker sees. Anyone else, Marketing among them,
 * goes to their own area (wrongDoorPath: Marketing > Campaigns for Marketing).
 */
export async function requireBrokerPortal(): Promise<AppSession> {
  const session = await requireAuth();
  const { user } = session;
  if (!user.isBroker && !(user.isStaff && can(user, { trip: ["view"] }))) {
    redirect(wrongDoorPath(user, "/brokers"));
  }
  return session;
}

/** Captain pages (e.g. /profile/captain); anyone else goes to their own area. */
export async function requireCaptain(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isCaptain) redirect(wrongDoorPath(session.user, "/profile/captain"));
  return session;
}

/** The crew page (/profile/crew); anyone without the crew role goes to their own area. */
export async function requireCrew(): Promise<AppSession> {
  const session = await requireAuth();
  if (!session.user.isCrew) redirect(wrongDoorPath(session.user, "/profile/crew"));
  return session;
}
