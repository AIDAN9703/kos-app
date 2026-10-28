import type { ReactNode } from "react";
import Image from "next/image";
import { TopBand } from "@/shared/admin/components/top-nav/TopBand";
import { PORTAL_LINKS } from "@/shared/lib/constants/navigation-data";

/**
 * The owner pages without a login or tabs (the answer link, the invite), in
 * the owner portal's glass theme: the portal's top band with the logo and
 * "Owner portal", then the page. Its gutters match the portal's, which
 * GlassPage undoes to run edge to edge.
 */
export function OwnerGlassFrame({ children }: { children: ReactNode }) {
  return (
    <div
      data-admin-theme
      className="flex min-h-svh flex-col bg-background font-sans text-foreground antialiased"
    >
      <TopBand className="gap-3">
        <Image
          src="/icons/logo.png"
          alt="KOS Yachts"
          width={40}
          height={40}
          priority
          className="size-10 object-contain"
        />
        <span className="text-lg font-semibold tracking-tight">{PORTAL_LINKS.owner.label}</span>
      </TopBand>
      <main className="flex flex-1 flex-col overflow-x-clip px-4 py-4 md:px-6 md:py-6 xl:px-12">
        <div className="flex min-h-full flex-1 flex-col">{children}</div>
      </main>
    </div>
  );
}
