import type { Metadata } from "next";
import Link from "next/link";
import { landingFor } from "@/features/auth/landing";
import { Button } from "@/shared/components/ui/button";
import { getSession } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = {
  title: "No access",
  robots: { index: false, follow: false },
};

/**
 * Where someone lands when they can't open a page (the proxy and
 * requireAdmin for /admin, a trip page's AccessDenied). Signed in, one
 * button to their own area (landingFor); signed out, Sign in.
 */
export default async function ForbiddenPage() {
  const session = await getSession();
  const next = session ? landingFor(session.user) : { href: "/sign-in", label: "Sign in" };

  return (
    <div className="flex items-center justify-center px-4 py-24">
      <div className="w-full max-w-md text-center">
        <h1 className="mb-8 text-2xl font-semibold text-foreground">
          You don&apos;t have access to that page.
        </h1>

        <div className="flex flex-col items-center gap-4">
          <Button asChild size="pill">
            <Link href={next.href}>{next.label}</Link>
          </Button>
          <Link
            href="/"
            className="text-sm text-muted-foreground hover:text-foreground hover:underline"
          >
            View the website
          </Link>
        </div>
      </div>
    </div>
  );
}
