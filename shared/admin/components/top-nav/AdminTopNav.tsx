"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ADMIN_NAV_ITEMS,
  ADMIN_SETTINGS_HREF,
  BROKER_NAV_ITEMS,
  PORTAL_LINKS,
  type AdminNavItem,
} from "@/shared/lib/constants/navigation-data";
import { useToday } from "@/shared/lib/hooks/use-today";
import { cn } from "@/shared/lib/utils/general-utils";
import { AccountMenu, type TopNavUser } from "./AccountMenu";
import { NavPill } from "./NavPill";
import { PagesSheet } from "./PagesSheet";
import { PortalSwitcher } from "./PortalSwitcher";
import { TopBand } from "./TopBand";

const PORTALS: Record<
  "admin" | "broker",
  { home: string; pages: AdminNavItem[]; settings: string | null }
> = {
  admin: { home: "/admin", pages: ADMIN_NAV_ITEMS, settings: ADMIN_SETTINGS_HREF },
  broker: { home: "/brokers", pages: BROKER_NAV_ITEMS, settings: null },
};

export type TopNavPortal = keyof typeof PORTALS;

const within = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

/** Up to this many pages sit inline on a phone; more go in the menu sheet. */
const INLINE_PAGES = 3;

function isCurrent(pathname: string, page: AdminNavItem, home: string) {
  if (page.alsoActiveFor?.some((path) => within(pathname, path))) return true;
  if (page.href === home) return pathname === home;
  return within(pathname, page.href);
}

/**
 * The top bar (PORTALS 3.1), a glass band over the page:
 * - lg and up: the logo, "Admin" and today's date (a switcher to the
 *   person's other portals, when they have one), then every page as a
 *   labelled pill, then `actions` (search, +, the bell, the gear) and the
 *   account, all on one row.
 * - md to lg: the pills drop to a second row.
 * - below md: the first page (Today) stays beside a round menu button that
 *   opens every page, and the controls stay. Below sm the logo, Today and
 *   the date give way: the menu button, the portal's name (its switcher, or
 *   the way home), then the controls. A portal with only a few pages and no
 *   gear (the broker portal's three) keeps every pill inline instead, on a
 *   row of their own below md: a sheet would only add a tap.
 */
export function AdminTopNav({
  portal,
  user,
  actions,
}: {
  portal: TopNavPortal;
  user: TopNavUser;
  actions?: ReactNode;
}) {
  const { home, pages, settings } = PORTALS[portal];
  // "Admin", "Broker portal": the same names the switcher lists.
  const title = PORTAL_LINKS[portal].label;
  const pathname = usePathname();
  const today = useToday("EEE, MMM d");
  const items = pages.map((page) => ({ ...page, active: isCurrent(pathname, page, home) }));
  const pinned = items[0];
  // The gear hides below md in the admin layout, so a portal with Settings always has the sheet.
  const sheet = pages.length > INLINE_PAGES || settings !== null;

  return (
    <TopBand className="flex-wrap gap-x-2 gap-y-3 sm:gap-x-3 lg:flex-nowrap lg:gap-x-6">
      <div className="flex min-w-0 shrink-0 items-center gap-3">
        <Link
          href={home}
          aria-label={`${title} home`}
          className="hidden shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring sm:block"
        >
          <Image
            src="/icons/logo.png"
            alt="KOS Yachts"
            width={40}
            height={40}
            priority
            className="size-10 shrink-0 object-contain"
          />
        </Link>
        <PortalSwitcher
          current={portal}
          portals={user.portals ?? []}
          href={home}
          subtitle={today}
          nameOnlyOnPhone
        />
      </div>

      {sheet ? (
        <PagesSheet
          title={`${title} pages`}
          pages={items}
          settings={settings ? { href: settings, active: within(pathname, settings) } : null}
          // On a phone the menu leads the row, before the portal's name.
          className="max-sm:order-first md:hidden"
        />
      ) : null}
      {sheet && pinned ? (
        <NavPill
          href={pinned.href}
          label={pinned.label}
          icon={pinned.icon}
          active={pinned.active}
          className="hidden sm:flex md:hidden"
        />
      ) : null}

      <nav
        aria-label="Pages"
        className={cn(
          "order-last w-full min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] lg:order-none lg:w-auto lg:overflow-visible",
          sheet ? "hidden md:flex" : "flex"
        )}
      >
        {items.map((page) => (
          <NavPill
            key={page.href}
            href={page.href}
            label={page.label}
            icon={page.icon}
            active={page.active}
          />
        ))}
      </nav>

      <div className="ml-auto flex shrink-0 items-center gap-2">
        {actions}
        <AccountMenu user={user} portal={portal} showTwoFactor={portal === "admin"} />
      </div>
    </TopBand>
  );
}
