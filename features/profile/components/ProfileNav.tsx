"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UnreadCount } from "@/features/chat/components/ChatRoot";
import { ScrollFade } from "@/shared/components/ScrollFade";
import { Button } from "@/shared/components/ui/button";
import { Tab, TabList } from "@/shared/components/ui/tabs";
import { PROFILE_MESSAGES_HREF } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  PROFILE_NAV_ITEMS,
  isProfileNavItemActive,
  roleNavItems,
  type ProfileNavItem,
} from "../profile.nav";
import type { ProfileRoles } from "./ProfileIdentity";

/*
 * Both navs read the path, so they're client components. Messages carries
 * the guest's unread count (the layout's ChatRoot). Words only: no icons.
 */

/**
 * The rail's navigation on desktop: the section's pages, then the places a
 * person's roles open, then (for everyone who doesn't own a boat yet) one
 * quiet line about listing a boat.
 */
export function ProfileNav({ roles }: { roles: ProfileRoles }) {
  const pathname = usePathname();
  const roleItems = roleNavItems(roles);

  return (
    <nav aria-label="Profile" className="mt-6">
      <ul className="flex flex-col gap-1">
        {PROFILE_NAV_ITEMS.map((item) => (
          <li key={item.href}>
            <RailLink item={item} active={isProfileNavItemActive(item, pathname)} />
          </li>
        ))}
      </ul>
      {roleItems.length > 0 ? (
        <>
          <p className="mb-2 mt-8 px-3 text-caption font-semibold text-muted-foreground">
            Your roles
          </p>
          <ul className="flex flex-col gap-1">
            {roleItems.map((item) => (
              <li key={item.href}>
                <RailLink item={item} active={isProfileNavItemActive(item, pathname)} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {roles.isOwner ? null : (
        <div className="mt-8 border-t border-border px-3 pt-6">
          <p className="text-meta text-muted-foreground">Own a boat?</p>
          <Button asChild variant="link" size="sm" className="mt-1">
            <Link href="/list-your-boat">List it with KOS Yachts</Link>
          </Button>
        </div>
      )}
    </nav>
  );
}

/**
 * The same pages as underline tabs on phones, each in one short word. The
 * hairline runs the tab row's full width; className is its gutter (layout).
 */
export function ProfileTabs({ roles, className }: { roles: ProfileRoles; className?: string }) {
  const pathname = usePathname();
  const items = [...PROFILE_NAV_ITEMS, ...roleNavItems(roles)];
  const current = items.find((item) => isProfileNavItemActive(item, pathname))?.href ?? null;

  return (
    <nav aria-label="Profile">
      <ScrollFade selected={current}>
        <TabList className={cn("min-w-max", className)}>
          {items.map((item) => {
            const active = item.href === current;
            return (
              <Tab key={item.href} asChild active={active}>
                <Link href={item.href} aria-current={active ? "page" : undefined}>
                  {item.shortLabel ?? item.label}
                  {item.href === PROFILE_MESSAGES_HREF ? <UnreadCount /> : null}
                </Link>
              </Tab>
            );
          })}
        </TabList>
      </ScrollFade>
    </nav>
  );
}

function RailLink({ item, active }: { item: ProfileNavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex h-10 items-center rounded-control px-3 text-body transition-colors duration-150",
        active
          ? "bg-muted font-semibold text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      )}
    >
      {item.label}
      {item.href === PROFILE_MESSAGES_HREF ? (
        <span className="ml-auto">
          <UnreadCount />
        </span>
      ) : null}
    </Link>
  );
}
