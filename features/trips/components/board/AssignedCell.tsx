"use client";

import { ChevronDown } from "lucide-react";
import {
  assignLock,
  assignOptions,
  type AssignedTo,
  type StaffOption,
} from "@/features/pipeline/domain/assign-picker";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { AssignMenuItems, BrokerTag, ClaimButton, StaffAvatar } from "../shared/Assignee";

/** "Jane Ortiz" → "Jane". */
const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name;

function Who({ who, you }: { who: AssignedTo; you: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <StaffAvatar name={who.name} />
      <span className="truncate text-sm text-foreground">{you ? "You" : firstWord(who.name)}</span>
      <BrokerTag who={who} />
    </span>
  );
}

/**
 * Who a lead or trip is assigned to, in an admin's Trips row (PORTALS 9.2):
 * their avatar and name ("Broker" beside a broker's), or Claim. Reassign
 * from the name, or give an unassigned one to someone with the chevron
 * beside Claim: the admins, and for a super admin the guest's own broker. A
 * broker's row reads only for a plain admin (assignLock). A done or closed
 * one nobody has is just "—": there's nothing left to claim. The clicks
 * never open the row. A broker's rows are all their own: no column.
 */
export function AssignedCell({
  what,
  assigned,
  clientBroker,
  viewerId,
  staff,
  movesBrokers,
  claimable = true,
  busy,
  onClaim,
  onAssign,
}: {
  what: "trip" | "lead";
  assigned: AssignedTo | null;
  /** The guest's own broker, for a super admin's menu (null for anyone else). */
  clientBroker: { userId: string; name: string } | null;
  viewerId: string;
  /** The admins. */
  staff: StaffOption[];
  /** A super admin: may give it to a broker or take it from one. */
  movesBrokers: boolean;
  /** False on Done and Closed rows: no Claim, no Assign to. */
  claimable?: boolean;
  busy: boolean;
  onClaim: () => void;
  onAssign: (userId: string | null) => void;
}) {
  const options = assignOptions(staff, clientBroker, movesBrokers);
  const lock = assignLock(assigned, movesBrokers, what);
  const menu = (
    <DropdownMenuContent align="end" className="max-h-72 w-60 overflow-y-auto">
      <DropdownMenuLabel>{assigned ? "Reassign" : "Assign to"}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {options.length === 0 ? <DropdownMenuItem disabled>No admins</DropdownMenuItem> : null}
      <AssignMenuItems
        staff={options}
        assignedId={assigned?.userId ?? null}
        viewerId={viewerId}
        disabled={busy}
        onAssign={onAssign}
      />
    </DropdownMenuContent>
  );

  // Read only: the row link stays clickable over it, and the reason is read out, not shown.
  if (assigned && lock) {
    return (
      <span className="inline-flex max-w-full py-0.5 pr-2.5">
        <Who who={assigned} you={assigned.userId === viewerId} />
        <span className="sr-only">. {lock}</span>
      </span>
    );
  }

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
              <Who who={assigned} you={assigned.userId === viewerId} />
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
