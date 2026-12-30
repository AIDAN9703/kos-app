import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { AuthFrame } from "@/features/auth/components/AuthFrame";
import { afterSignInPath } from "@/features/auth/landing";
import { currentRequestParam, getSession } from "@/shared/lib/utils/auth-utils";

/**
 * Sign in and forgot password. Someone already signed in goes where signing
 * in would take them: a guest whose account lacks a name or a phone number to
 * /complete-account, everyone else to the page they asked for
 * (?callbackUrl=), else their own area, the same answer as /after-sign-in. It has to be the same:
 * a text code is checked in a server action that sets the session cookie, so
 * Next renders this layout again in that action's answer, and this redirect
 * runs alongside the panel's own move to /after-sign-in.
 */
const Layout = async ({ children }: { children: ReactNode }) => {
  const session = await getSession();
  if (session) redirect(afterSignInPath(session.user, currentRequestParam("callbackUrl")));
  return <AuthFrame>{children}</AuthFrame>;
};

export default Layout;
