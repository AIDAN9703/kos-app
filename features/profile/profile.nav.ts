import {
  CalendarDays,
  LayoutDashboard,
  MessageSquare,
  Settings,
  type LucideIcon,
} from "lucide-react";
import {
  AREA_LINKS,
  areasFor,
  PROFILE_MESSAGES_HREF,
} from "@/shared/lib/constants/navigation-data";

/**
 * The profile section's own navigation: a stacked list in the rail on desktop
 * and underline tabs on phones (ProfileNav, ProfileTabs), placed by
 * ProfileFrame. Site-wide links to these pages live in
 * shared/lib/constants/navigation-data.ts.
 */
export interface ProfileNavItem {
  href: string;
  label: string;
  /** The phone tab's word, so the four tabs fit at 375px; the label otherwise. */
  shortLabel?: string;
  icon: LucideIcon;
  /** Only highlight on an exact path match (the overview would otherwise match everything). */
  exact?: boolean;
}

export const PROFILE_NAV_ITEMS: ProfileNavItem[] = [
  { href: "/profile", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/profile/trips", label: "My trips", shortLabel: "Trips", icon: CalendarDays },
  { href: PROFILE_MESSAGES_HREF, label: "Messages", icon: MessageSquare },
  { href: "/profile/settings", label: "Account settings", shortLabel: "Account", icon: Settings },
];

/** The places a person's roles open up, in the one order the menus use too (areasFor). */
export function roleNavItems(roles: {
  isAdmin: boolean;
  isBroker: boolean;
  isOwner: boolean;
  isCaptain: boolean;
  isCrew: boolean;
}): ProfileNavItem[] {
  return areasFor(roles).map((key) => AREA_LINKS[key]);
}

export function isProfileNavItemActive(item: ProfileNavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * A page that takes the whole width, with no rail and no phone tabs: one
 * trip's page (/profile/trips/[id]), read like a reservation.
 */
export function isProfileFocusRoute(pathname: string): boolean {
  return /^\/profile\/trips\/[^/]+\/?$/.test(pathname);
}

/** The phone tabs show everywhere but a focus route and an open conversation, which fills the screen. */
export function showsProfileTabs(pathname: string): boolean {
  if (isProfileFocusRoute(pathname)) return false;
  return !pathname.startsWith(`${PROFILE_MESSAGES_HREF}/`);
}

/**
 * Messages, the list or a conversation: from 1024px its two panes fill the
 * screen and scroll on their own, so the page itself has no footer to scroll to.
 */
export function isProfileMessagesRoute(pathname: string): boolean {
  return pathname === PROFILE_MESSAGES_HREF || pathname.startsWith(`${PROFILE_MESSAGES_HREF}/`);
}
