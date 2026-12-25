"use client";

import { Check, ChevronDown } from "lucide-react";
import Link from "next/link";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";

/** The region picker once there are too many for a row of pills: the picked one, and a menu of links. */
export function RegionMenu({
  links,
  activeHref,
}: {
  links: { href: string; label: string }[];
  activeHref: string;
}) {
  const picked = links.find((l) => l.href === activeHref) ?? links[0];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Region: ${picked.label}`}
          className="glass-chip inline-flex h-10 max-w-full shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium text-foreground transition-colors hover:bg-glass-hover data-[state=open]:bg-glass-hover"
        >
          <span className="truncate">{picked.label}</span>
          <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {links.map((l) => (
          <DropdownMenuItem key={l.href} asChild>
            <Link href={l.href} aria-current={l === picked ? "page" : undefined}>
              <span className="flex-1">{l.label}</span>
              {l === picked ? <Check aria-hidden className="size-4" /> : null}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
