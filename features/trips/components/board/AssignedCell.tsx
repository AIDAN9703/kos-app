"use client";

import { ChevronDown } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { AssignMenuItems, ClaimButton, StaffAvatar } from "../shared/Assignee";

export interface StaffOption {
  userId: string;
  name: string;
}

/** "Jane Ortiz" → "Jane". */
const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name;

function Who({ name, you }: { name: string; you: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <StaffAvatar name={name} />
      <span className="truncate text-sm text-foreground">{you ? "You" : firstWord(name)}</span>
    </span>
  );
}

/**
 * Who a lead or trip is assigned to, in an admin's Trips row (PORTALS 9.2):
 * their avatar and name, or Claim. Reassign from the name, or give an
 * unassigned one to someone with the chevron beside Claim. A done or closed
 * one nobody has is just "—": there's nothing left to claim. The clicks
 * never open the row. A broker's rows are all their own: no column.
 */
export function AssignedCell({
  assigned,
  viewerId,
  staff,
  claimable = true,
  busy,
  onClaim,
  onAssign,
}: {
  assigned: { userId: string; name: string } | null;
  viewerId: string;
  staff: StaffOption[];
  /** False on Done and Closed rows: no Claim, no Assign to. */
  claimable?: boolean;
  busy: boolean;
  onClaim: () => void;
  onAssign: (userId: string | null) => void;
}) {
  const menu = (
    <DropdownMenuContent align="end" className="max-h-72 w-60 overflow-y-auto">
      <DropdownMenuLabel>{assigned ? "Reassign" : "Assign to"}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {staff.length === 0 ? (
        <DropdownMenuItem disabled>No admins or brokers</DropdownMenuItem>
      ) : null}
      <AssignMenuItems
        staff={staff}
        assignedId={assigned?.userId ?? null}
        viewerId={viewerId}
        disabled={busy}
        onAssign={onAssign}
      />
    </DropdownMenuContent>
  );

  if (assigned) {
    return (
      <span onClick={(e) => e.stopPropagation()} className="relative z-10 inline-flex max-w-full">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={busy}
              title={`${assigned.name} · reassign`}
              aria-label={`Assigned to ${assigned.name}, reassign`}
              className="inline-flex max-w-full items-center rounded-full py-0.5 pr-2.5 transition-colors hover:bg-glass-inset disabled:opacity-60"
            >
              <Who name={assigned.name} you={assigned.userId === viewerId} />
            </button>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      </span>
    );
  }

  if (!claimable) return <span className="text-sm text-muted-foreground">—</span>;

  return (
    <span
      onClick={(e) => e.stopPropagation()}
      className="relative z-10 inline-flex items-center gap-1"
    >
      <ClaimButton busy={busy} onClick={onClaim} />
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="glass"
            size="icon-round"
            disabled={busy}
            aria-label="Assign to someone"
          >
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        {menu}
      </DropdownMenu>
    </span>
  );
}
