import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { withCallback } from "@/features/auth/client/safe-redirect";
import { afterSignInPath } from "@/features/auth/landing";
import { getSession } from "@/shared/lib/utils/auth-utils";
import { parseStringParam } from "@/shared/lib/utils/search-params-utils";

export const metadata: Metadata = {
  title: "Signing in",
  robots: { index: false, follow: false },
};

type Param = string | string[] | undefined;

/**
 * Where every way in finishes (afterSignInHref): a guest whose account lacks
 * a name or a phone number gives them first (/complete-account), and everyone
 * else goes on to the page they asked for (?callbackUrl=), else their own
 * area (afterSignInPath). It only
 * reads the session, never makes one; with none, it's back to sign in,
 * keeping the page asked for. A page, not a route handler, so the router
 * follows its redirect inside the navigation and the address never stays in
 * history. Outside the (auth) group, whose layout would send it on first.
 */
export default async function AfterSignInPage({
  searchParams,
}: {
  searchParams: Promise<{ callbackUrl?: Param }>;
}) {
  // A repeated ?callbackUrl= arrives as an array: the first one counts.
  const asked = parseStringParam((await searchParams).callbackUrl);
  const session = await getSession();
  if (!session) redirect(withCallback("/sign-in", asked));
  redirect(afterSignInPath(session.user, asked));
}
