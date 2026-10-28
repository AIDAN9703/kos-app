"use client";

import Link from "next/link";
import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { PORTAL_LINKS, type PortalKey } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";

/**
 * The portal's name and a line under it (today's date, or the owner's name)
 * beside the logo. For someone who can
 * open more than one portal (an admin who is also a broker or an owner, a
 * broker who owns a boat), the name gets a chevron and opens a menu to
 * switch: each portal with a line on what it's for, a check on this one.
 * With one portal it links home, like the logo. `nameOnlyOnPhone` drops the
 * line under the name below sm, where the bar's controls need the room.
 */
export function PortalSwitcher({
  current,
  portals,
  subtitle,
  href,
  nameOnlyOnPhone = false,
  className,
}: {
  current: PortalKey;
  /** What this person may open (portalsFor). */
  portals: PortalKey[];
  subtitle: string;
  /** Where the name goes when there's no switcher: this portal's home. */
  href: string;
  /** Below sm, the name alone: no line under it. */
  nameOnlyOnPhone?: boolean;
  className?: string;
}) {
  // The name the switcher's menu uses too (PORTAL_LINKS), so the two can't drift.
  const title = PORTAL_LINKS[current].label;
  const words = (
    <span className="min-w-0 text-left leading-tight">
      <span className="flex items-center gap-1 text-[15px] font-semibold tracking-tight text-foreground">
        {title}
        {portals.length > 1 ? (
          <ChevronDown className="size-3.5 text-muted-foreground" aria-hidden />
        ) : null}
      </span>
      <span
        className={cn(
          "block h-4 truncate text-xs text-muted-foreground",
          nameOnlyOnPhone && "hidden sm:block"
        )}
      >
        {subtitle}
      </span>
    </span>
  );
  if (portals.length < 2)
    return (
      <Link
        href={href}
        className={cn(
          "min-w-0 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring",
          className
        )}
      >
        {words}
      </Link>
    );

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`${title}: switch portal`}
          className={cn(
            "-mx-2 min-w-0 rounded-xl px-2 py-1 outline-none transition-colors hover:bg-foreground/10 focus-visible:ring-2 focus-visible:ring-ring",
            className
          )}
        >
          {words}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={10} className="w-72">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          Switch to
        </DropdownMenuLabel>
        {portals.map((key) => {
          const p = PORTAL_LINKS[key];
          return (
            <DropdownMenuItem key={key} asChild className="cursor-pointer items-start gap-3 py-2.5">
              <Link href={p.href}>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{p.label}</span>
                  <span className="block text-xs text-muted-foreground">{p.blurb}</span>
                </span>
                {key === current ? <Check className="mt-0.5 size-4 text-primary" /> : null}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
