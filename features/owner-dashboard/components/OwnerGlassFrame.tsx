import type { ReactNode } from "react";
import { PortalLogo } from "@/shared/admin/components/top-nav/PortalLogo";
import { TopBand } from "@/shared/admin/components/top-nav/TopBand";
import { PORTAL_LINKS } from "@/shared/lib/constants/navigation-data";

/**
 * The owner pages without a login or tabs (the answer link, the invite), in
 * the owner portal's theme (data-owner-theme: the site's light theme, made
 * warm): the portal's top bar at the website's width with the crest and
 * "Owner portal", then the page. Its gutters match the portal's, which
 * GlassPage undoes to run edge to edge.
 */
export function OwnerGlassFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-owner-theme
      className="flex min-h-svh flex-col bg-background font-sans text-foreground antialiased"
    >
      <TopBand width="site" className="gap-3">
        <PortalLogo portal="owner" />
        <span className="text-[15px] font-semibold tracking-tight">{PORTAL_LINKS.owner.label}</span>
      </TopBand>
      <main className="flex flex-1 flex-col overflow-x-clip px-4 py-4 md:px-6 md:py-6 xl:px-12">
        <div className="flex min-h-full flex-1 flex-col">{children}</div>
      </main>
    </div>
  );
}
