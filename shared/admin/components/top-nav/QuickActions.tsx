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
import { quickActionsFor } from "@/shared/lib/constants/navigation-data";
import { useAdminCan } from "../AdminAccess";
import { circleClass } from "./controls";

/**
 * The + circle (PORTALS 3.3): start a trip, log a lead, or add a boat, an
 * owner or a person from anywhere. New owner opens its sheet in place. Only
 * what the viewer's role may start (quickActionsFor); with nothing, no +.
 */
export function QuickActions() {
  const { openNewOwner } = useCommandBar();
  const actions = quickActionsFor(useAdminCan());
  if (actions.length === 0) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button type="button" className={circleClass} aria-label="New" title="New">
          <Plus />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="w-max max-w-[calc(100vw-2rem)]">
        {actions.map((action) => {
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
              className="cursor-pointer px-3 whitespace-nowrap"
              onSelect={openNewOwner}
            >
              {body}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem
              key={action.label}
              asChild
              className="cursor-pointer px-3 whitespace-nowrap"
            >
              <Link href={action.href}>{body}</Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
