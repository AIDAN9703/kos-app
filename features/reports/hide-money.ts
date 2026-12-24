import "server-only";

import { cookies } from "next/headers";

/**
 * The Dashboard's Hide money switch (PORTALS 9.1, BUSINESS-RULES 13): a
 * cookie on this browser, sent only under /admin, so no other page or API
 * route ever receives it (the KOS Agent's /api/admin/assistant included). A
 * display preference, not a permission: it can only take money off the
 * Dashboard, never grant anything, and the money doors still check the
 * money permission for themselves. No database row: the browser holds it,
 * not the person. The database tests mock this module.
 */

export const HIDE_MONEY_COOKIE = "kos_hide_money";

/** Only the admin's pages see it. */
const PATH = "/admin";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** Whether this browser has money hidden on the Dashboard. */
export async function readHideMoney(): Promise<boolean> {
  return (await cookies()).get(HIDE_MONEY_COOKIE)?.value === "1";
}

/** Hides money on this browser for a year, or shows it again (the cookie goes). Server Actions only. */
export async function writeHideMoney(hide: boolean): Promise<void> {
  const jar = await cookies();
  if (hide) {
    jar.set(HIDE_MONEY_COOKIE, "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: PATH,
      maxAge: ONE_YEAR,
    });
  } else {
    jar.delete({ name: HIDE_MONEY_COOKIE, path: PATH });
  }
}
