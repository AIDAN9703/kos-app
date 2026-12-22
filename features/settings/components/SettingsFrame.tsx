"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { SegmentedNav } from "@/shared/admin/filters";
import { cn } from "@/shared/lib/utils/general-utils";
import { activeSettingsHref, settingsGroupsFor } from "@/shared/lib/constants/navigation-data";

/**
 * Settings' frame (PORTALS 3.3): the left rail of sections beside the
 * section's own page. Each settings page renders it inside its one
 * GlassPage, with its own requirePage, and puts its GlassHeader (the
 * section's name, and its gold New … in `actions`) first inside. Not a
 * layout: GlassPage must stay the page's outer box, a layout can't choose
 * `fill`, and the editors (a post, a campaign) have no rail.
 *
 * From lg the rail is a sticky column of words, grouped Business and
 * Marketing, each section only for a role that opens it (settingsGroupsFor:
 * Marketing sees the Marketing group alone). Below lg the same sections are
 * one SegmentedNav row above the page, scrolling sideways.
 *
 * `fill`: for a list page in `GlassPage fill` (Add-ons, Mailing list, Blog), so the
 * table's own box scrolls and AdminListShell keeps the pager in view.
 */
export function SettingsFrame({ fill = false, children }: { fill?: boolean; children: ReactNode }) {
  const groups = settingsGroupsFor(useAdminCan());
  const active = activeSettingsHref(usePathname());
  return (
    <div
      className={cn(
        "lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8 xl:gap-12",
        fill && "flex min-h-0 flex-1 flex-col lg:grid-rows-[minmax(0,1fr)]"
      )}
    >
      {/* The page's <main> scrolls, and GlassPage clips rather than scrolls, so the rail stays put. */}
      <aside className="hidden lg:sticky lg:top-0 lg:block lg:self-start">
        <nav aria-label="Settings">
          {/* As tall as the section's GlassHeader row, so the two line up. */}
          <p className="mb-5 flex min-h-10 items-center px-3 text-lg font-semibold text-title">
            Settings
          </p>
          {groups.map(({ group, sections }, index) => (
            <div key={group} className={index > 0 ? "mt-6" : undefined}>
              {/* The group's name labels its list, so a screen reader says which group a link is in. */}
              <p
                id={`settings-group-${group}`}
                className="mb-1.5 px-3 text-[13px] font-medium text-muted-foreground"
              >
                {group}
              </p>
              <ul aria-labelledby={`settings-group-${group}`} className="flex flex-col gap-0.5">
                {sections.map(({ href, label }) => {
                  const current = href === active;
                  return (
                    <li key={href}>
                      <Link
                        href={href}
                        aria-current={current ? "page" : undefined}
                        className={cn(
                          "flex h-9 items-center rounded-full px-3 text-sm font-medium transition-colors",
                          // SegmentedNav's neutral current pill: gold is for actions.
                          current
                            ? "bg-glass text-foreground shadow-sm ring-1 ring-inset ring-glass-border"
                            : "text-muted-foreground hover:bg-glass-inset hover:text-foreground"
                        )}
                      >
                        {label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </aside>
      <SegmentedNav
        label="Settings"
        links={groups.flatMap(({ sections }) =>
          sections.map(({ href, label }) => ({ href, label }))
        )}
        activeHref={active}
        className="mb-5 lg:hidden"
      />
      <div className={cn("min-w-0", fill && "flex min-h-0 flex-1 flex-col")}>{children}</div>
    </div>
  );
}
