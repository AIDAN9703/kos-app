"use client";

import { usePathname } from "next/navigation";
import { CalendarDays, LayoutDashboard, Ship, Wallet, type LucideIcon } from "lucide-react";
import { PortalNav } from "@/shared/admin/components/top-nav/PortalNav";
import type { PortalKey } from "@/shared/lib/constants/navigation-data";
import { OWNER_TABS, isOwnerTabActive, type OwnerTabIcon } from "../owner.nav";
import type { OwnerView } from "../owner.types";
import { OwnerAccountMenu } from "./OwnerAccountMenu";

const ICONS: Record<OwnerTabIcon, LucideIcon> = {
  overview: LayoutDashboard,
  boats: Ship,
  charters: CalendarDays,
  earnings: Wallet,
};

/**
 * The owner portal's top bar, the portals' one layout (PortalNav) at the
 * website's width: the site's crest, "Owner portal" and the owner's name (a
 * switcher to the person's other portals; switching between owners is in
 * the account menu), the tabs as pills (the current one navy), and the
 * account menu (Team, the owner switcher, the way out). Below lg the tabs
 * are a track under the top row that shares the width equally.
 */
export function OwnerHeader({
  view,
  user,
}: {
  view: OwnerView;
  user: { name: string; email: string; image: string | null; portals?: PortalKey[] };
}) {
  const tabs = OWNER_TABS.filter((tab) => !tab.ownersOnly || view.role === "OWNER");
  const pathname = usePathname();

  return (
    <PortalNav
      portal="owner"
      portals={user.portals ?? []}
      home="/owner"
      subtitle={view.accountName}
      width="site"
      pages={tabs.map((tab) => ({
        href: tab.href,
        label: tab.label,
        icon: ICONS[tab.icon],
        active: isOwnerTabActive(tab, pathname),
      }))}
      account={<OwnerAccountMenu view={view} user={user} />}
    />
  );
}
