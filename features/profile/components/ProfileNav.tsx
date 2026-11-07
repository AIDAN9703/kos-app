"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { UnreadCount } from "@/features/chat/components/ChatRoot";
import { PROFILE_MESSAGES_HREF } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  PROFILE_NAV_ITEMS,
  isProfileNavItemActive,
  roleNavItems,
  LIST_YOUR_BOAT_ITEM,
  type ProfileNavItem,
} from "../profile.nav";
import type { ProfileRoles } from "./ProfileIdentity";

interface ProfileNavProps {
  roles: ProfileRoles;
}

/**
 * Section navigation. Desktop: a stacked list under the identity card.
 * Phones: one scrollable tab strip with the same entries.
 * Items are resolved here (not passed in) because their icons are components,
 * which can't be serialised across the server → client boundary. Messages
 * carries the guest's unread count (the layout's ChatRoot).
 */
export function ProfileNav({ roles }: ProfileNavProps) {
  const pathname = usePathname();
  const roleItems = roleNavItems(roles);
  const invite = roles.isOwner ? null : LIST_YOUR_BOAT_ITEM;

  return (
    <>
      {/* Desktop — stacked */}
      <nav aria-label="Profile" className="hidden border-t border-gray-200 pt-6 lg:block">
        <ul className="space-y-0.5">
          {PROFILE_NAV_ITEMS.map((item) => (
            <li key={item.href}>
              <RailLink item={item} active={isProfileNavItemActive(item, pathname)} />
            </li>
          ))}
        </ul>
        {roleItems.length > 0 ? (
          <>
            <p className="mt-6 mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
              Your roles
            </p>
            <ul className="space-y-0.5">
              {roleItems.map((item) => (
                <li key={item.href}>
                  <RailLink item={item} active={isProfileNavItemActive(item, pathname)} />
                </li>
              ))}
            </ul>
          </>
        ) : null}
        {invite ? (
          <>
            <p className="mt-6 mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground">
              Own a boat?
            </p>
            <RailLink item={invite} active={false} />
          </>
        ) : null}
      </nav>

      {/* Phone / tablet — tab strip */}
      <nav
        aria-label="Profile"
        className="-mx-4 border-b border-gray-200 px-4 sm:-mx-8 sm:px-8 lg:hidden"
      >
        <ul className="hide-scrollbar flex gap-6 overflow-x-auto">
          {[...PROFILE_NAV_ITEMS, ...roleItems, ...(invite ? [invite] : [])].map((item) => {
            const active = isProfileNavItemActive(item, pathname);
            return (
              <li key={item.href} className="shrink-0">
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex items-center gap-2 border-b-2 py-3 text-sm font-semibold transition-colors",
                    active
                      ? "border-gold text-primary"
                      : "border-transparent text-slate-500 hover:text-primary"
                  )}
                >
                  {item.label}
                  {item.href === PROFILE_MESSAGES_HREF ? <UnreadCount /> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

function RailLink({ item, active }: { item: ProfileNavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] transition-colors",
        active
          ? "bg-slate-100 font-semibold text-primary"
          : "text-slate-600 hover:bg-slate-50 hover:text-primary"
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
