"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { SegmentedNav } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import {
  ADMIN_SETTINGS_HREF,
  ADMIN_SETTINGS_TABS,
  settingsTabsFor,
} from "@/shared/lib/constants/navigation-data";

/** The tab a settings path belongs to: the longest tab path it sits under. */
function activeTab(pathname: string): string {
  const match = ADMIN_SETTINGS_TABS.filter(
    (t) =>
      t.href !== ADMIN_SETTINGS_HREF && (pathname === t.href || pathname.startsWith(`${t.href}/`))
  ).sort((a, b) => b.href.length - a.href.length)[0];
  return match?.href ?? ADMIN_SETTINGS_HREF;
}

/**
 * The gear's tabs (PORTALS 3.3): Business rules, Add-ons, Campaigns, Blog,
 * Regions, Automations, 20px above the tab's content, each only for a role
 * that opens it (settingsTabsFor: Marketing sees Campaigns and Blog). A tab
 * with something to make (a post, a campaign, an add-on) passes its
 * `action`, a SettingsNewButton, which sits at the row's right end: the
 * tab's next step, so its toolbar below holds only search and filters. On a
 * phone the tabs scroll sideways beside it.
 */
export function SettingsTabs({ action }: { action?: ReactNode }) {
  const pathname = usePathname();
  const tabs = settingsTabsFor(useAdminCan());
  return (
    <div className="mb-5 flex items-center gap-3">
      {/* The tabs take the row beside the action; where they don't fit, they scroll and fade
          inside their own track (SegmentedNav), with the current tab kept in view. */}
      <div className="flex min-w-0 flex-1">
        <SegmentedNav
          label="Settings"
          links={tabs.map(({ href, label }) => ({ href, label }))}
          activeHref={activeTab(pathname)}
        />
      </div>
      {action ? <div className="flex shrink-0 items-center">{action}</div> : null}
    </div>
  );
}

/**
 * A Settings tab's gold "New …" button, for SettingsTabs' `action`: the
 * words from sm, the round gold + of the list pages (ListTitle) on a phone.
 * A link (`href`) or a button (`onClick`, with `busy` while it works).
 */
export function SettingsNewButton({
  label,
  href,
  onClick,
  busy = false,
}: {
  /** "New post" */
  label: string;
  href?: string;
  onClick?: () => void;
  busy?: boolean;
}) {
  const icon = busy ? <Loader2 className="animate-spin" /> : <Plus />;
  // One of the two shows at a time (display: none hides the other from screen readers too).
  const round = { size: "icon", className: "rounded-full sm:hidden" } as const;
  const words = { size: "pill", className: "max-sm:hidden" } as const;
  if (href) {
    return (
      <>
        <Button asChild {...round}>
          <Link href={href} aria-label={label} title={label}>
            {icon}
          </Link>
        </Button>
        <Button asChild {...words}>
          <Link href={href}>
            {icon}
            {label}
          </Link>
        </Button>
      </>
    );
  }
  return (
    <>
      <Button
        type="button"
        {...round}
        aria-label={label}
        title={label}
        disabled={busy}
        onClick={onClick}
      >
        {icon}
      </Button>
      <Button type="button" {...words} disabled={busy} onClick={onClick}>
        {icon}
        {label}
      </Button>
    </>
  );
}
