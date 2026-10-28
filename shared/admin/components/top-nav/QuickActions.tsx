"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useCommandBar } from "@/shared/admin/components/command-bar/CommandBarProvider";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { ADMIN_QUICK_ACTIONS } from "@/shared/lib/constants/navigation-data";
import { circleClass } from "./controls";

/**
 * The + circle (PORTALS 3.3): start a trip, log a lead, or add a boat, an
 * owner or a person from anywhere. New owner opens its sheet in place.
 */
export function QuickActions() {
  const { openNewOwner } = useCommandBar();
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={circleClass} aria-label="New" title="New">
          <Plus />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={10}
        className="w-max max-w-[calc(100vw-2rem)] rounded-2xl p-1.5"
      >
        {ADMIN_QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          const body = (
            <>
              <Icon className="size-4 shrink-0" />
              {action.label}
            </>
          );
          return action.opens === "new-owner" ? (
            <DropdownMenuItem
              key={action.label}
              className="cursor-pointer gap-2 rounded-xl px-3 py-2 whitespace-nowrap"
              onSelect={openNewOwner}
            >
              {body}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              key={action.label}
              asChild
              className="cursor-pointer gap-2 rounded-xl px-3 py-2 whitespace-nowrap"
            >
              <Link href={action.href}>{body}</Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
