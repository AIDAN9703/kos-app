import type { ReactNode } from "react";
import Image from "next/image";

/**
 * The owner pages without a login or tabs (the answer link, the invite), in
 * the owner portal's glass theme: the logo and "Owner portal", then the page.
 * Its gutters match the portal's, which GlassPage undoes to run edge to edge.
 */
export function OwnerGlassFrame({ children }: { children: ReactNode }) {
  return (
    <div data-admin-theme className="flex min-h-svh flex-col bg-background font-sans text-foreground antialiased">
      <header className="flex items-center gap-3 px-4 py-3 md:px-6 xl:px-12">
        <Image src="/icons/logo.png" alt="KOS Yachts" width={36} height={36} priority className="size-9 object-contain" />
        <span className="text-base font-semibold tracking-tight">Owner portal</span>
      </header>
      <main className="flex flex-1 flex-col overflow-x-clip px-4 py-4 md:px-6 md:py-6 xl:px-12">
        <div className="flex min-h-full flex-1 flex-col">{children}</div>
      </main>
    </div>
  );
}
