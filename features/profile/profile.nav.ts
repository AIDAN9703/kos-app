import {
  CalendarDays,
  LayoutDashboard,
  MessageSquare,
  Settings,
  Ship,
  type LucideIcon,
} from "lucide-react";
import {
  AREA_LINKS,
  areasFor,
  PROFILE_MESSAGES_HREF,
} from "@/shared/lib/constants/navigation-data";

/**
 * The profile section's own navigation — rendered as a stacked list beside the
 * content on desktop and a scrollable tab strip on phones (ProfileNav).
 * Site-wide links to these pages live in shared/lib/constants/navigation-data.ts.
 */
export interface ProfileNavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Only highlight on an exact path match (the overview would otherwise match everything). */
  exact?: boolean;
}

export const PROFILE_NAV_ITEMS: ProfileNavItem[] = [
  { href: "/profile", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/profile/trips", label: "My trips", icon: CalendarDays },
  { href: PROFILE_MESSAGES_HREF, label: "Messages", icon: MessageSquare },
  { href: "/profile/settings", label: "Account settings", icon: Settings },
];

/** For everyone who isn't an owner yet: the way into "List your boat". */
export const LIST_YOUR_BOAT_ITEM: ProfileNavItem = {
  href: "/list-your-boat",
  label: "List your boat",
  icon: Ship,
};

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
