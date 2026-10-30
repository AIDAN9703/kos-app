import type { Metadata } from "next";

import { safeRedirectPath } from "@/features/auth/client/safe-redirect";
import { getMyTwoFactorState } from "@/features/auth/two-factor.data";
import { TwoFactorScreen } from "@/features/auth/components/two-factor/TwoFactorScreen";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { adminStepUpEnforced, getSession, TWO_FACTOR_PATH } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Two-factor sign-in · Admin" };
export const dynamic = "force-dynamic";

/**
 * Where an admin sets up two-factor or enters this session's code (rule
 * 13.2). requireAdmin sends them here with `callbackUrl` while the step-up
 * is pending, and lets this page itself render.
 */

/**
 * The admin or broker page to go back to: same site only, and never this
 * page. The path is cleaned the way the browser would read it first
 * (safeRedirectPath), so "/admin/../..//evil.com" can't pass the prefix check.
 */
function nextPath(raw: string | string[] | undefined): string | null {
  const value = safeRedirectPath(Array.isArray(raw) ? raw[0] : raw, "");
  if (!value) return null;
  const pathname = value.split(/[?#]/, 1)[0].replace(/\/$/, "");
  if (pathname === TWO_FACTOR_PATH || !/^\/(admin|brokers)(\/|$)/.test(pathname)) return null;
  return value;
}

export default async function AdminTwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, state, session] = await Promise.all([
    searchParams,
    getMyTwoFactorState(),
    getSession(),
  ]);

  // The page's frame and title like any other; the panels under it keep a reading width.
  return (
    <GlassPage>
      <GlassHeader
        title="Two-factor sign-in"
        meta={
          <span className="glass-chip inline-flex h-6 items-center px-2.5 text-xs font-semibold text-foreground">
            {state.enrolled ? "On" : "Off"}
          </span>
        }
      />
      <TwoFactorScreen
        state={state}
        required={adminStepUpEnforced()}
        email={session?.user.email ?? ""}
        next={nextPath(params.callbackUrl)}
      />
    </GlassPage>
  );
}
