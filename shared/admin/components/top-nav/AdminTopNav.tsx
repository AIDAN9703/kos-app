"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ADMIN_NAV_ITEMS,
  ADMIN_SETTINGS_HREF,
  BROKER_NAV_ITEMS,
  type AdminNavItem,
} from "@/shared/lib/constants/navigation-data";
import { useToday } from "@/shared/lib/hooks/use-today";
import { cn } from "@/shared/lib/utils/general-utils";
import { AccountMenu, type TopNavUser } from "./AccountMenu";
import { NavPill } from "./NavPill";
import { PagesSheet } from "./PagesSheet";

const PORTALS: Record<
  "admin" | "broker",
  { title: string; home: string; pages: AdminNavItem[]; settings: string | null }
> = {
  admin: { title: "Admin", home: "/admin", pages: ADMIN_NAV_ITEMS, settings: ADMIN_SETTINGS_HREF },
  broker: { title: "Brokers", home: "/brokers", pages: BROKER_NAV_ITEMS, settings: null },
};

export type TopNavPortal = keyof typeof PORTALS;

const within = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);

/** Up to this many pages sit inline on a phone; more go in the menu sheet. */
const INLINE_PAGES = 3;

function isCurrent(pathname: string, page: AdminNavItem, home: string) {
  if (page.alsoActiveFor?.some((path) => within(pathname, path))) return true;
  if (page.href === home) return pathname === home;
  return within(pathname, page.href);
}

/**
 * The top bar (PORTALS 3.1), a glass band over the page:
 * - lg and up: the logo, "Admin" and today's date, then every page as a
 *   labelled pill, then `actions` (search, +, the bell, the gear) and the
 *   account, all on one row.
 * - md to lg: the pills drop to a second row.
 * - below md: the first page (Today) stays, the others open from a round
 *   menu button, and the controls stay. Below sm the logo gives way too:
 *   Today is the way home. A portal with only a few pages and no gear (the
 *   broker portal's three) keeps every pill inline instead: a sheet would
 *   only add a tap.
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
  const { title, home, pages, settings } = PORTALS[portal];
  const pathname = usePathname();
  const today = useToday("EEE, MMM d");
  const [pinned, ...rest] = pages.map((page) => ({ ...page, active: isCurrent(pathname, page, home) }));
  // The gear hides below md in the admin layout, so a portal with Settings always has the sheet.
  const sheet = pages.length > INLINE_PAGES || settings !== null;

  // Same side padding and max width as the page area (AdminShell, GlassPage compact).
  return (
    <header className="shrink-0 border-b border-glass-border px-4 shadow-[0_18px_50px_-36px_rgb(0_0_0/0.85)] [background-image:linear-gradient(180deg,var(--glass),var(--glass-fade))] md:px-6 xl:px-12">
      <div className="mx-auto flex w-full max-w-[1680px] flex-wrap items-center gap-x-2 gap-y-3 py-3 sm:gap-x-3 lg:h-[72px] lg:flex-nowrap lg:gap-x-6 lg:py-0">
        <Link
          href={home}
          className="hidden min-w-0 shrink-0 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex"
        >
          <Image
            src="/icons/logo.png"
            alt="KOS Yachts"
            width={40}
            height={40}
            priority
            className="size-10 shrink-0 object-contain"
          />
          <span className="min-w-0 leading-tight">
            <span className="block text-[15px] font-semibold tracking-tight text-foreground">{title}</span>
            <span className="block h-4 truncate text-xs text-muted-foreground">{today}</span>
          </span>
        </Link>

        {sheet && rest.length > 0 ? (
          <PagesSheet
            title={`${title} pages`}
            pages={rest}
            settings={settings ? { href: settings, active: within(pathname, settings) } : null}
            className="md:hidden"
          />
        ) : null}
        {sheet && pinned ? (
          <NavPill
            href={pinned.href}
            label={pinned.label}
            icon={pinned.icon}
            active={pinned.active}
            className="md:hidden"
          />
        ) : null}

        <nav
          aria-label="Pages"
          className={cn(
            "order-last w-full min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] lg:order-none lg:w-auto lg:overflow-visible",
            sheet ? "hidden md:flex" : "flex"
          )}
        >
          {pages.map((page) => (
            <NavPill
              key={page.href}
              href={page.href}
              label={page.label}
              icon={page.icon}
              active={isCurrent(pathname, page, home)}
            />
          ))}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          {actions}
          <AccountMenu user={user} showTwoFactor={portal === "admin"} />
        </div>
      </div>
    </header>
  );
}
