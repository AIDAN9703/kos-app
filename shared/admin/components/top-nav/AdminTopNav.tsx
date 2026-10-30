"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import {
  ADMIN_NAV_ITEMS,
  ADMIN_SETTINGS_HREF,
  BROKER_NAV_ITEMS,
  type AdminNavItem,
} from "@/shared/lib/constants/navigation-data";
import { useToday } from "@/shared/lib/hooks/use-today";
import { AccountMenu, AccountMenuLink, type TopNavUser } from "./AccountMenu";
import { PortalNav } from "./PortalNav";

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

function isCurrent(pathname: string, page: AdminNavItem, home: string) {
  if (page.alsoActiveFor?.some((path) => within(pathname, path))) return true;
  if (page.href === home) return pathname === home;
  return within(pathname, page.href);
}

/**
 * The admin's and the broker's top bar (PORTALS 3.1), the portals' one
 * layout (PortalNav): the logo, "Admin" or "Broker portal" with today's date
 * (a switcher to the person's other portals, when they have one), every
 * page as a labelled pill, then `actions` (search, +, the bell, the gear)
 * and the account. Below lg the pages are a track under the top row; the
 * admin's Settings joins them below md, where its layout hides the gear.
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
  const pathname = usePathname();
  const today = useToday("EEE, MMM d");

  return (
    <PortalNav
      portal={portal}
      portals={user.portals ?? []}
      home={home}
      subtitle={today}
      pages={pages.map((page) => ({ ...page, active: isCurrent(pathname, page, home) }))}
      settings={settings ? { href: settings, active: within(pathname, settings) } : null}
      actions={actions}
      account={
        <AccountMenu user={user} portal={portal}>
          {/* Where an admin sets it up before it's required. */}
          {portal === "admin" ? (
            <AccountMenuLink href="/admin/two-factor" icon={ShieldCheck}>
              Two-factor sign-in
            </AccountMenuLink>
          ) : null}
        </AccountMenu>
      }
    />
  );
}
