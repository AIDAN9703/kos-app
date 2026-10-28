"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, LayoutDashboard, Ship, Wallet, type LucideIcon } from "lucide-react";
import { NavPill } from "@/shared/admin/components/top-nav/NavPill";
import { PortalSwitcher } from "@/shared/admin/components/top-nav/PortalSwitcher";
import { TopBand } from "@/shared/admin/components/top-nav/TopBand";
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
 * The portal's top bar, the admin's glass band: logo, "Owner portal" and the
 * owner's name on the left (a switcher to the person's other portals, like
 * the admin's; switching between owners is in the account menu), the tabs as the
 * admin's pills (the current one gold), and the account menu (Team, the
 * owner switcher, Exit). Below lg the tabs get their own row, a frosted
 * track that shares the width equally, so every tab shows on a phone with
 * nothing to scroll.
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
    <TopBand className="flex-wrap gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:gap-4">
      <div className="flex min-w-0 items-center gap-3 justify-self-start">
        <Link
          href="/owner"
          className="shrink-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
          current="owner"
          portals={user.portals ?? []}
          href="/owner"
          subtitle={view.accountName}
        />
      </div>

      <nav
        aria-label="Owner portal"
        className="order-last flex w-full items-center gap-1 rounded-full border border-glass-border bg-glass-strong p-1 lg:order-none lg:w-auto lg:border-0 lg:bg-transparent lg:p-0"
      >
        {tabs.map((tab) => (
          <NavPill
            key={tab.href}
            href={tab.href}
            label={tab.label}
            icon={ICONS[tab.icon]}
            active={isOwnerTabActive(tab, pathname)}
            className="h-9 min-w-0 flex-1 justify-center px-2 lg:h-10 lg:flex-none lg:px-3"
          />
        ))}
      </nav>

      <div className="ml-auto flex shrink-0 items-center lg:ml-0 lg:justify-self-end">
        <OwnerAccountMenu view={view} user={user} />
      </div>
    </TopBand>
  );
}
