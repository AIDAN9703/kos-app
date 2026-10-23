import "server-only";

import { redirect } from "next/navigation";

import { getSession } from "@/shared/lib/utils/auth-utils";

type Session = NonNullable<Awaited<ReturnType<typeof getSession>>>;

/** The sign-in page, on the way back to `returnTo` (a path on this site). */
export function signInHref(returnTo: string): string {
  return `/sign-in?callbackUrl=${encodeURIComponent(returnTo)}`;
}

/**
 * Pages: the signed-in session, else sign-in that comes back to `returnTo`
 * (section 10). The proxy only checks that a session cookie exists, so a
 * stale or revoked one (a password reset, signing out elsewhere) gets here.
 */
export async function requireSessionFor(returnTo: string): Promise<Session> {
  const session = await getSession();
  if (!session) redirect(signInHref(returnTo));
  return session;
}
