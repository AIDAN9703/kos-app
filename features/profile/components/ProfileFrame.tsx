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
 * The profile section's frame on the sand canvas, chosen by the path: the
 * rail beside the page on desktop and underline tabs over it on phones,
 * except on a focus route (one trip's page), which takes the whole width.
 * An open conversation keeps the rail but drops the phone tabs: it fills
 * the phone's screen. A trip's page leaves room under the footer for the
 * phone's bar along the bottom (TripActionBar), and Messages has no footer
 * from 1024px, where its panes fill the screen.
 */
export function ProfileFrame({ roles, identity, footer, children }: ProfileFrameProps) {
  const pathname = usePathname();
  const focus = isProfileFocusRoute(pathname);

  return (
    <div className="bg-sand">
      <div
        className={cn(
          "mx-auto flex min-h-[calc(100svh-var(--header-h))] max-w-[1200px] flex-col px-4 sm:px-8",
          focus && "max-lg:pb-[calc(5rem+env(safe-area-inset-bottom))]"
        )}
      >
        <div
          className={cn(
            "flex-1 py-6 sm:py-10",
            !focus && "lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-12"
          )}
        >
          {focus ? null : (
            <aside className="hidden space-y-6 lg:sticky lg:top-[calc(var(--header-h)+2.5rem)] lg:block lg:self-start">
              {identity}
              <ProfileNav roles={roles} />
            </aside>
          )}
          {showsProfileTabs(pathname) ? (
            <div className="-mt-6 mb-6 sm:-mt-10 sm:mb-8 lg:hidden">
              <ProfileTabs roles={roles} />
            </div>
          ) : null}
          <main className="min-w-0">{children}</main>
        </div>
        <div className={cn(isProfileMessagesRoute(pathname) && "lg:hidden")}>{footer}</div>
      </div>
    </div>
  );
}
