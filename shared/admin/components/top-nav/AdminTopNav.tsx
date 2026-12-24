"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import {
  ADMIN_SETTINGS_HREF,
  adminHomeFor,
  adminNavFor,
  brokerNavItems,
  mayAny,
  settingsHomeFor,
  type AdminNavItem,
  type MayDo,
} from "@/shared/lib/constants/navigation-data";
import { useToday } from "@/shared/lib/hooks/use-today";
import { useAdminCan } from "../AdminAccess";
import { AccountMenu, AccountMenuLink, YourProfileLink, type TopNavUser } from "./AccountMenu";
import { PortalNav } from "./PortalNav";

/**
 * Each portal's home (the logo, the name), pills and Settings. The admin's
 * follow the viewer's role (`may`): only the pills whose page it opens (the
 * Marketing pill on the viewer's first Marketing section), home its first
 * place (the Dashboard; Marketing > Calendar for Marketing), and Settings
 * the first section it opens, or none (Marketing has no gear).
 */
const PORTALS: Record<
  "admin" | "broker",
  (
    user: TopNavUser,
    may: MayDo
  ) => {
    /** The portal's own path: its pill lights only there, not on every page under it. */
    root: string;
    home: string;
    pages: AdminNavItem[];
    settings: string | null;
  }
> = {
  admin: (_user, may) => ({
    root: "/admin",
    home: adminHomeFor(may)?.href ?? "/admin",
    pages: adminNavFor(may),
    settings: settingsHomeFor(may),
  }),
  broker: (user) => ({
    root: "/brokers",
    home: "/brokers",
    pages: brokerNavItems(user.showsClients ?? false),
    settings: null,
  }),
};

export type TopNavPortal = keyof typeof PORTALS;

const within = (pathname: string, href: string) =>
  pathname === href || pathname.startsWith(`${href}/`);

function isCurrent(pathname: string, page: AdminNavItem, root: string) {
  if (page.alsoActiveFor?.some((path) => within(pathname, path))) return true;
  if (page.href === root) return pathname === root;
  return within(pathname, page.href);
}

/**
 * The admin's and the broker's top bar (PORTALS 3.1), the portals' one
 * layout (PortalNav): the logo, "Admin" or "Broker portal" with today's date
 * (a switcher to the person's other portals, when they have one), each
 * page the viewer's role opens as a labelled pill, then `actions` (search,
 * +, the bell, the gear)
 * and the account. Below lg (below xl for the admin's seven pills) the
 * pages are a track under the top row; the admin's Settings joins them
 * below md, where its layout hides the gear; the KOS Agent joins the account
 * menu there. Marketing's lone pill shows
 * only in the row, from lg.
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
  const may = useAdminCan();
  const { root, home, pages, settings } = PORTALS[portal](user, may);
  const pathname = usePathname();
  const today = useToday("EEE, MMM d");

  return (
    <PortalNav
      portal={portal}
      portals={user.portals ?? []}
      home={home}
      subtitle={today}
      pages={pages.map((page) => ({ ...page, active: isCurrent(pathname, page, root) }))}
      settings={settings ? { href: settings, active: within(pathname, ADMIN_SETTINGS_HREF) } : null}
      actions={actions}
      account={
        <AccountMenu user={user} portal={portal}>
          {portal === "admin" && mayAny(may, ADMIN_PAGE_ACCESS.assistant) ? (
            <AccountMenuLink href="/admin/assistant" icon={Sparkles} className="md:hidden">
              KOS Agent
            </AccountMenuLink>
          ) : null}
          <YourProfileLink />
        </AccountMenu>
      }
    />
  );
}
