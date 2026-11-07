import type { Metadata } from "next";
import type { ReactNode } from "react";
import { OwnerHeader } from "@/features/owner-dashboard/components/OwnerHeader";
import { OwnerViewBanner } from "@/features/owner-dashboard/components/OwnerViewBanner";
import { getMyOwnerView, requireOwnerPortal } from "@/features/owner-dashboard/owner.data";
import { portalsFor } from "@/shared/lib/constants/navigation-data";

// The template repeats the root layout's: a plain-string title here would
// reset it, and pages below the first level would lose "| KOS Yachts".
export const metadata: Metadata = {
  title: { default: "Owner portal", template: "%s | KOS Yachts" },
  robots: { index: false, follow: false },
};

/**
 * /owner — the owner portal, in the owner theme (data-owner-theme switches
 * globals.css to the site's light theme, made warm; the staff portals stay
 * dark). For people in an owner account, or an admin in "Open as owner"
 * (read-only, with a banner): requireOwnerPortal() sends everyone else to
 * their own area; proxy.ts handles sign-in.
 *
 * The page area's padding is the one GlassPage undoes so its background
 * runs edge to edge; GlassPage then sets the owner frame (the website's
 * 1200px container), the same width as the top bar's row.
 */
export default async function OwnerLayout({ children }: { children: ReactNode }) {
  const session = await requireOwnerPortal();
  const view = await getMyOwnerView();
  const user = {
    name: session.user.name,
    email: session.user.email,
    image: session.user.profileImage,
    // They're in this portal: the switcher lists it with its check. Not in "Open as owner": the
    // title stays a plain link, and leaving is "Back to admin", which ends the read-only view.
    portals: view.viewOnly
      ? []
      : Array.from(new Set([...portalsFor(session.user), "owner" as const])),
    isCaptain: !view.viewOnly && session.user.isCaptain,
    isCrew: !view.viewOnly && session.user.isCrew,
  };

  return (
    <div
      data-owner-theme
      className="flex h-svh flex-col overflow-hidden bg-background font-sans text-foreground antialiased"
    >
      {view.viewOnly ? <OwnerViewBanner accountName={view.accountName} /> : null}
      <OwnerHeader view={view} user={user} />
      <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6 xl:px-12">
        <div className="flex min-h-full flex-col">{children}</div>
      </main>
    </div>
  );
}
