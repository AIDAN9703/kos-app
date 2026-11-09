"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UnreadCount } from "@/features/chat/components/ChatRoot";
import { ScrollFade } from "@/shared/components/ScrollFade";
import { PROFILE_MESSAGES_HREF } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  PROFILE_NAV_ITEMS,
  isProfileNavItemActive,
  roleNavItems,
  type ProfileNavItem,
} from "../profile.nav";
import { ArrowLink } from "./ArrowLink";
import type { ProfileRoles } from "./ProfileIdentity";

/*
 * Items are resolved here (not passed in) because their icons are components,
 * which can't be serialised across the server → client boundary. Messages
 * carries the guest's unread count (the layout's ChatRoot).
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
    <nav aria-label="Profile">
      <ul className="space-y-0.5">
        {PROFILE_NAV_ITEMS.map((item) => (
          <li key={item.href}>
            <RailLink item={item} active={isProfileNavItemActive(item, pathname)} />
          </li>
        ))}
      </ul>
      {roleItems.length > 0 ? (
        <>
          <p className="mb-1.5 mt-6 px-3 text-[13px] text-slate-500">Your roles</p>
          <ul className="space-y-0.5">
            {roleItems.map((item) => (
              <li key={item.href}>
                <RailLink item={item} active={isProfileNavItemActive(item, pathname)} />
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {roles.isOwner ? null : (
        <div className="mt-8 space-y-1 border-t border-black/5 px-3 pt-5">
          <p className="text-[13px] text-slate-500">Own a boat?</p>
          <ArrowLink href="/list-your-boat">List it with KOS Yachts</ArrowLink>
        </div>
      )}
    </nav>
  );
}

/** The same pages as underline tabs on phones, each in one short word. */
export function ProfileTabs({ roles }: { roles: ProfileRoles }) {
  const pathname = usePathname();
  const items = [...PROFILE_NAV_ITEMS, ...roleNavItems(roles)];
  const current = items.find((item) => isProfileNavItemActive(item, pathname))?.href ?? null;

  return (
    <nav aria-label="Profile" className="-mx-4 border-b border-black/5 px-4 sm:-mx-8 sm:px-8">
      <ScrollFade selected={current}>
        <ul className="flex gap-6">
          {items.map((item) => {
            const active = item.href === current;
            return (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex min-h-11 items-center gap-2 border-b-2 text-sm font-semibold transition-colors",
                    active
                      ? "border-gold text-primary"
                      : "border-transparent text-slate-500 hover:text-primary"
                  )}
                >
                  {item.shortLabel ?? item.label}
                  {item.href === PROFILE_MESSAGES_HREF ? <UnreadCount /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </ScrollFade>
    </nav>
  );
}

function RailLink({ item, active }: { item: ProfileNavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-10 items-center gap-3 rounded-xl px-3 py-2 text-[15px] transition-colors",
        active
          ? "bg-white font-semibold text-primary shadow-sm"
          : "text-slate-600 hover:bg-white/60 hover:text-primary"
      )}
    >
      <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={active ? 2.25 : 1.75} />
      <span>{item.label}</span>
      {item.href === PROFILE_MESSAGES_HREF ? (
        <span className="ml-auto">
          <UnreadCount />
        </span>
      ) : null}
    </Link>
  );
}
