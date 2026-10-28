"use client";

import Link from "next/link";
import { Menu, Settings, type LucideIcon } from "lucide-react";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetTitle,
  SheetTrigger,
} from "@/shared/components/ui/sheet";
import { cn } from "@/shared/lib/utils/general-utils";
import { circleClass } from "./controls";

export interface SheetPage {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
}

function SheetRow({ href, label, icon: Icon, active }: SheetPage) {
  return (
    <SheetClose asChild>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "flex h-12 items-center gap-3 rounded-full px-4 text-[15px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          active
            ? "bg-primary font-semibold text-primary-foreground"
            : "font-medium text-foreground/85 hover:bg-glass-strong hover:text-foreground"
        )}
      >
        <Icon aria-hidden className="size-[18px] shrink-0" />
        {label}
      </Link>
    </SheetClose>
  );
}

/**
 * Below md, a round menu button that opens every page in a sheet (Today
 * first, the current one gold), with Settings (the gear, hidden there) last.
 */
export function PagesSheet({
  title,
  pages,
  settings,
  className,
}: {
  title: string;
  pages: SheetPage[];
  settings?: { href: string; active: boolean } | null;
  className?: string;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label="Open menu"
          title="Menu"
          className={cn(circleClass, className)}
        >
          <Menu />
        </button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="flex w-[min(20rem,85vw)] flex-col gap-1.5 border-glass-border bg-glass-solid p-4 pt-14"
      >
        <SheetTitle className="sr-only">{title}</SheetTitle>
        <nav aria-label="Pages" className="flex flex-col gap-1.5">
          {pages.map((page) => (
            <SheetRow key={page.href} {...page} />
          ))}
        </nav>
        {settings ? (
          <>
            <div aria-hidden className="mx-4 my-2 h-px bg-glass-border" />
            <SheetRow
              href={settings.href}
              label="Settings"
              icon={Settings}
              active={settings.active}
            />
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
