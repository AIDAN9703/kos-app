"use client";

import { usePathname } from "next/navigation";
import { SegmentedNav } from "@/shared/admin/filters";
import { ADMIN_SETTINGS_HREF, ADMIN_SETTINGS_TABS } from "@/shared/lib/constants/navigation-data";

/** The tab a settings path belongs to: the longest tab path it sits under. */
function activeTab(pathname: string): string {
  const match = ADMIN_SETTINGS_TABS.filter(
    (t) => t.href !== ADMIN_SETTINGS_HREF && (pathname === t.href || pathname.startsWith(`${t.href}/`))
  ).sort((a, b) => b.href.length - a.href.length)[0];
  return match?.href ?? ADMIN_SETTINGS_HREF;
}

/**
 * The gear's tabs (PORTALS 3.3): Business rules, Add-ons, Campaigns, Blog,
 * Regions, Automations. On a phone the row scrolls sideways.
 */
export function SettingsTabs() {
  const pathname = usePathname();
  return (
    <div className="-mx-4 mb-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
      <SegmentedNav
        label="Settings"
        links={ADMIN_SETTINGS_TABS.map(({ href, label }) => ({ href, label }))}
        activeHref={activeTab(pathname)}
      />
    </div>
  );
}
