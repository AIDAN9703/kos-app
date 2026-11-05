"use client";

import type { ReactNode } from "react";
import { Check, ChevronDown } from "lucide-react";
import { PersonRoleChip } from "@/features/people/components/PersonRoleChips";
import {
  assigneeTag,
  type AssignedTo,
  type StaffOption,
} from "@/features/pipeline/domain/assign-picker";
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
 * trip page and the lead page: the staff avatar, a broker's "Broker" tag,
 * Claim (the admin's Trips rows), and the assignee pill that reassigns from
 * a menu, or reads only while a plain admin looks at a broker's
 * (assign-picker.ts).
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

/** "Broker" beside a broker's name: the broker role's chip, text only, no icon. */
export function BrokerTag({ who }: { who: { broker?: boolean } | null }) {
  return assigneeTag(who) ? <PersonRoleChip role="broker" className="shrink-0 px-2" /> : null;
}

/** Claim an unassigned lead or trip for yourself. */
export function ClaimButton({ busy, onClick }: { busy?: boolean; onClick: () => void }) {
  return (
    <Button type="button" variant="glass" size="pill-sm" disabled={busy} onClick={onClick}>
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
  staff: StaffOption[];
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
          <BrokerTag who={s} />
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
 * who can assign, themselves among the people), else the assignee or "No one".
 * A broker's name carries "Broker" for those who assign; `lock` (assignLock)
 * shows it read only, with why under it.
 */
export function AssigneeControl({
  assigned,
  staff,
  viewerId,
  canAssign,
  lock = null,
  busy,
  onAssign,
}: {
  /** `broker` only for those who assign: the broker portal never tags one. */
  assigned: (Omit<AssignedTo, "broker"> & { broker?: boolean }) | null;
  /** Who it can be assigned to (assignOptions); empty for someone who can't assign. */
  staff: StaffOption[];
  viewerId: string;
  canAssign: boolean;
  /** Why the viewer can't move it (assignLock), or null. */
  lock?: string | null;
  busy?: boolean;
  onAssign: (userId: string | null) => void;
}) {
  let control: ReactNode;
  if (canAssign && staff.length > 0 && !lock) {
    control = (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            disabled={busy}
            className="inline-flex h-9 min-w-0 items-center gap-2 rounded-full bg-glass-strong py-0 pl-1 pr-3 font-semibold text-foreground transition-colors hover:bg-glass-hover disabled:opacity-60 data-[state=open]:bg-glass-hover"
          >
            {assigned ? <StaffAvatar name={assigned.name} /> : null}
            <span className={cn("truncate", !assigned && "pl-2 text-muted-foreground")}>
              {assigned ? assigned.name : "No one"}
            </span>
            <BrokerTag who={assigned} />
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
      <span
        className="inline-flex min-w-0 items-center gap-2 font-semibold"
        title={lock ?? undefined}
      >
        <StaffAvatar name={assigned.name} />
        <span className="truncate">{assigned.name}</span>
        {canAssign ? <BrokerTag who={assigned} /> : null}
      </span>
    );
  } else {
    control = <span className="text-muted-foreground">No one</span>;
  }
  const row = (
    <span className="flex min-w-0 items-center gap-2">
      <span className="shrink-0 text-muted-foreground">Assigned to</span>
      {control}
    </span>
  );
  if (!lock) return row;
  return (
    <span className="flex min-w-0 flex-col items-start gap-0.5 sm:items-end">
      {row}
      <span className="text-xs text-muted-foreground">{lock}</span>
    </span>
  );
}
