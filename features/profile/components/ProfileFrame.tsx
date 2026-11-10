"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils/general-utils";
import { isProfileFocusRoute, isProfileMessagesRoute, showsProfileTabs } from "../profile.nav";
import type { ProfileRoles } from "./ProfileIdentity";
import { ProfileNav, ProfileTabs } from "./ProfileNav";

interface ProfileFrameProps {
  roles: ProfileRoles;
  /** Who's signed in, at the top of the desktop rail (rendered on the server). */
  identity: ReactNode;
  footer: ReactNode;
  children: ReactNode;
}

/**
 * The profile section's frame on the white page, chosen by the path:
 * - most pages: the rail beside the page on desktop, underline tabs over it
 *   on phones, the footer under it;
 * - one trip's page (a focus route): the whole width, no rail or tabs, and
 *   room under the footer for the phone's bar (TripActionBar);
 * - Messages: full bleed. From 1024px its panes fill the screen under the
 *   site header and scroll on their own, with no rail or footer. On a phone
 *   the list keeps the tabs; an open conversation fills the screen.
 */
export function ProfileFrame({ roles, identity, footer, children }: ProfileFrameProps) {
  const pathname = usePathname();
  const focus = isProfileFocusRoute(pathname);
  const tabs = showsProfileTabs(pathname);

  if (isProfileMessagesRoute(pathname)) {
    return (
      <div className="flex min-h-[calc(100svh-var(--header-h))] flex-col bg-background">
        {tabs ? (
          <div className="lg:hidden">
            <ProfileTabs roles={roles} className="px-4" />
          </div>
        ) : null}
        <main className="min-w-0 flex-1 lg:h-[calc(100svh-var(--header-h))]">{children}</main>
        <div className="px-4 lg:hidden">{footer}</div>
      </div>
    );
  }

  return (
    <div className="bg-background">
      <div
        className={cn(
          "mx-auto flex min-h-[calc(100svh-var(--header-h))] max-w-[1120px] flex-col px-4 sm:px-6 lg:px-10",
          focus && "max-lg:pb-[calc(5rem+env(safe-area-inset-bottom))]"
        )}
      >
        {tabs ? (
          <div className="-mx-4 sm:-mx-6 lg:hidden">
            <ProfileTabs roles={roles} className="px-4 sm:px-6" />
          </div>
        ) : null}
        <div
          className={cn(
            "flex-1 py-8 lg:py-12",
            !focus && "lg:grid lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-16"
          )}
        >
          {focus ? null : (
            <aside className="hidden lg:sticky lg:top-[calc(var(--header-h)+3rem)] lg:block lg:self-start">
              {identity}
              <ProfileNav roles={roles} />
            </aside>
          )}
          <main className="min-w-0">{children}</main>
        </div>
        {footer}
      </div>
    </div>
  );
}
