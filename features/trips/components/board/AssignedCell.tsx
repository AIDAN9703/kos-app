"use client";

import { CheckCircle2, ChevronDown } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { adminInitials } from "@/shared/lib/utils/people-display";

export interface StaffOption {
  userId: string;
  name: string;
}

/** "Jane Ortiz" → "Jane". */
const firstWord = (name: string) => name.trim().split(/\s+/)[0] || name;

function Who({ name, you }: { name: string; you: boolean }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span
        aria-hidden
        className="inline-grid size-7 shrink-0 place-items-center rounded-full bg-glass-strong text-[11px] font-bold text-foreground ring-1 ring-inset ring-glass-border"
      >
        {adminInitials(name).slice(0, 1) || "?"}
      </span>
      <span className="truncate text-sm text-foreground">{you ? "You" : firstWord(name)}</span>
    </span>
  );
}

/**
 * Who a lead or trip is assigned to, in a Trips row (PORTALS 9.2): their
 * avatar and name, or Claim. Admins reassign from the name, or give an
 * unassigned one to someone with the chevron beside Claim. The clicks never
 * open the row.
 */
export function AssignedCell({
  assigned,
  viewerId,
  staff,
  canAssign,
  busy,
  onClaim,
  onAssign,
}: {
  assigned: { userId: string; name: string } | null;
  viewerId: string;
  staff: StaffOption[];
  canAssign: boolean;
  busy: boolean;
  onClaim: () => void;
  onAssign: (userId: string | null) => void;
}) {
  const menu = (
    <DropdownMenuContent align="end" className="w-52">
      <DropdownMenuLabel>{assigned ? "Reassign" : "Assign to"}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      {staff.length === 0 ? (
        <DropdownMenuItem disabled>No admins or brokers</DropdownMenuItem>
      ) : (
        staff.map((s) => {
          const current = s.userId === assigned?.userId;
          return (
            <DropdownMenuItem key={s.userId} disabled={busy || current} onClick={() => onAssign(s.userId)}>
              <span className="truncate">
                {s.name}
                {s.userId === viewerId ? " (you)" : ""}
              </span>
              {current ? <CheckCircle2 className="ml-auto size-4 text-success" /> : null}
            </DropdownMenuItem>
          );
        })
      )}
      {assigned ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={busy} onClick={() => onAssign(null)}>
            Unassign
          </DropdownMenuItem>
        </>
      ) : null}
    </DropdownMenuContent>
  );

  if (assigned) {
    const who = <Who name={assigned.name} you={assigned.userId === viewerId} />;
    if (!canAssign) return <span title={assigned.name}>{who}</span>;
    return (
      <span onClick={(e) => e.stopPropagation()} className="relative z-10 inline-flex max-w-full">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={busy}
              title={`${assigned.name} · reassign`}
              aria-label={`Assigned to ${assigned.name}, reassign`}
              className="-mx-1.5 inline-flex max-w-full items-center rounded-full px-1.5 py-0.5 transition-colors hover:bg-glass-inset disabled:opacity-60"
            >
              {who}
            </button>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      </span>
    );
  }

  return (
    <span onClick={(e) => e.stopPropagation()} className="relative z-10 inline-flex items-center gap-1">
      <Button
        type="button"
        variant="glass"
        className="h-8 rounded-full border-0 px-4 text-[13px] font-semibold"
        disabled={busy}
        onClick={onClaim}
      >
        {busy ? "Claiming…" : "Claim"}
      </Button>
      {canAssign ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="glass"
              size="icon"
              className="size-8 rounded-full border-0"
              disabled={busy}
              aria-label="Assign to someone"
            >
              <ChevronDown className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      ) : null}
    </span>
  );
}
