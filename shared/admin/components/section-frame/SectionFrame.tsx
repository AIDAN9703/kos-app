"use client";

import { useId, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAdminCan } from "@/shared/admin/components/AdminAccess";
import { SegmentedNav } from "@/shared/admin/filters";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  activeSectionHref,
  sectionsFor,
  type AdminSectionArea,
} from "@/shared/lib/constants/navigation-data";

/**
 * The frame of an area made of sections (PORTALS 3.3): Settings (the gear,
 * ADMIN_SETTINGS_AREA) and Marketing (the last pill, ADMIN_MARKETING_AREA).
 * The left rail of the area's sections beside the section's own page. Each
 * section's page renders it inside its one GlassPage, with its own
 * requirePage, and puts its GlassHeader (the section's name, and its gold
 * New … in `actions`) first inside. Not a layout: GlassPage must stay the
 * page's outer box, a layout can't choose `fill`, and the editors (a post,
 * a campaign) have no rail.
 *
 * From lg the rail is a sticky column of words under the area's name, one
 * list, each section only for a role that opens it (sectionsFor). Below lg
 * the same sections are one SegmentedNav row above the page, scrolling
 * sideways. The current section is the longest one the path sits under
 * (activeSectionHref), so an editor's page lights its list.
 *
 * `fill`: for a list page in `GlassPage fill` (Add-ons, Mailing list, Blog),
 * so the table's own box scrolls and AdminListShell keeps the pager in view.
 */
export function SectionFrame({
  area,
  fill = false,
  children,
}: {
  area: AdminSectionArea;
  fill?: boolean;
  children: ReactNode;
}) {
  const sections = sectionsFor(area.sections, useAdminCan());
  const active = activeSectionHref(area.sections, usePathname());
  const titleId = useId();
  return (
    <div
      className={cn(
        "lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8 xl:gap-12",
        fill && "flex min-h-0 flex-1 flex-col lg:grid-rows-[minmax(0,1fr)]"
      )}
    >
      {/* The page's <main> scrolls, and GlassPage clips rather than scrolls, so the rail stays put. */}
      <aside className="hidden lg:sticky lg:top-0 lg:block lg:self-start">
        <nav aria-label={area.label}>
          {/* As tall as the section's GlassHeader row, so the two line up. It labels the list. */}
          <p
            id={titleId}
            className="mb-5 flex min-h-10 items-center px-3 text-lg font-semibold text-title"
          >
            {area.label}
          </p>
          <ul aria-labelledby={titleId} className="flex flex-col gap-0.5">
            {sections.map(({ href, label }) => {
              const current = href === active;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={current ? "page" : undefined}
                    className={cn(
                      "flex h-9 items-center rounded-full px-3 text-sm font-medium transition-colors",
                      // Neutral in Settings, cream in Marketing, as SegmentedNav: gold is for actions.
                      current
                        ? "bg-picked text-picked-foreground shadow-sm ring-1 ring-inset ring-picked-border"
                        : "text-muted-foreground hover:bg-rail-hover hover:text-foreground"
                    )}
                  >
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </aside>
      <SegmentedNav
        label={area.label}
        links={sections.map(({ href, label }) => ({ href, label }))}
        activeHref={active ?? ""}
        className="mb-5 lg:hidden"
      />
      <div className={cn("min-w-0", fill && "flex min-h-0 flex-1 flex-col")}>{children}</div>
    </div>
  );
}
