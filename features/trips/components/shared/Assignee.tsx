"use client";

import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { cn } from "@/shared/lib/utils/general-utils";
import { adminInitials } from "@/shared/lib/utils/people-display";

/**
 * Who a lead or trip is assigned to, drawn the same on the Trips list, the
 * trip page and the lead page: the staff avatar, Claim, and the assignee
 * pill that reassigns from a menu.
 */

/** A staff member's initials in a round chip. */
export function StaffAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-grid size-7 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-semibold text-foreground",
        className
      )}
    >
      {adminInitials(name) || "?"}
    </span>
  );
}

/** Claim an unassigned lead or trip for yourself. */
export function ClaimButton({
  busy,
  onClick,
  className,
}: {
  busy?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="glass"
      className={cn("h-8 rounded-full border-0 px-4 text-[13px] font-semibold", className)}
      disabled={busy}
      onClick={onClick}
    >
      {busy ? "Claiming…" : "Claim"}
    </Button>
  );
}

/** The people in an assign menu, with a check on the current one and Unassign. */
export function AssignMenuItems({
  staff,
  assignedId,
  viewerId,
  disabled,
  onAssign,
}: {
  staff: { userId: string; name: string }[];
  assignedId: string | null;
  viewerId: string;
  disabled?: boolean;
  onAssign: (userId: string | null) => void;
}) {
  return (
    <>
      {staff.map((s) => (
        <DropdownMenuItem
          key={s.userId}
          disabled={disabled}
          onSelect={() => {
            if (s.userId !== assignedId) onAssign(s.userId);
          }}
        >
          <StaffAvatar name={s.name} />
          <span className="min-w-0 flex-1 truncate">
            {s.name}
            {s.userId === viewerId ? " (me)" : ""}
          </span>
          {s.userId === assignedId ? <Check className="size-4" /> : null}
        </DropdownMenuItem>
      ))}
      {assignedId ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={disabled} onSelect={() => onAssign(null)}>
            Unassign
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  );
}

/**
 * "Assigned to" on a record's contact line: the pill that reassigns (staff
 * who can assign), the assignee, or "No one" and Claim.
 */
export function AssigneeControl({
  assigned,
  staff,
  viewerId,
  canAssign,
  busy,
  onAssign,
  onClaim,
}: {
  assigned: { userId: string; name: string } | null;
  /** Who it can be assigned to; empty for someone who can't assign. */
  staff: { userId: string; name: string }[];
  viewerId: string;
  canAssign: boolean;
  busy?: boolean;
  onAssign: (userId: string | null) => void;
  /** Claim, for an unassigned one (null when the viewer can't claim it). */
  onClaim: (() => void) | null;
}) {
  let control: ReactNode;
  if (canAssign && staff.length > 0) {
    control = (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={busy}
            className="inline-flex h-9 min-w-0 items-center gap-2 rounded-full bg-glass-strong py-0 pl-1 pr-3 font-semibold text-foreground transition-colors hover:bg-foreground/15 disabled:opacity-60"
          >
            {assigned ? <StaffAvatar name={assigned.name} /> : null}
            <span className={cn("truncate", !assigned && "pl-2 text-muted-foreground")}>
              {assigned ? assigned.name : "No one"}
            </span>
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-72 w-60 overflow-y-auto">
          <AssignMenuItems
            staff={staff}
            assignedId={assigned?.userId ?? null}
            viewerId={viewerId}
            disabled={busy}
            onAssign={onAssign}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    );
  } else if (assigned) {
    control = (
      <span className="inline-flex min-w-0 items-center gap-2 font-semibold">
        <StaffAvatar name={assigned.name} />
        <span className="truncate">{assigned.name}</span>
      </span>
    );
  } else {
    control = (
      <>
        <span className="text-muted-foreground">No one</span>
        {onClaim ? <ClaimButton busy={busy} onClick={onClaim} /> : null}
      </>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-muted-foreground">Assigned to</span>
      {control}
    </span>
  );
}
