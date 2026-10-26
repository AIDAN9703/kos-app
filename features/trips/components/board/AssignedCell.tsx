"use client";

import type { ComponentProps } from "react";
import { CheckCircle2, Plus } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/shared/components/ui/dropdown-menu";
import { cn } from "@/shared/lib/utils/general-utils";
import { adminInitials } from "@/shared/lib/utils/people-display";

export interface StaffOption {
  userId: string;
  name: string;
}

/** The same 28px circle wherever a row offers one click (the old board's). Takes a Radix trigger's props. */
function RowCircleButton({ className, ...props }: ComponentProps<"button">) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex size-7 items-center justify-center rounded-full bg-foreground/10 text-[10px] font-semibold text-muted-foreground transition-colors hover:bg-foreground/20 hover:text-foreground disabled:opacity-50",
        className
      )}
    />
  );
}

/**
 * Who a trip or an inquiry is assigned to, in a list row (rule 5.2). Admins
 * get one click to assign (+) or reassign (the initials). Brokers claim an
 * unassigned one; their own reads "You". The click never opens the row.
 */
export function AssignedCell({
  assignedId,
  assignedName,
  viewerId,
  staff,
  canAssign,
  busy,
  onClaim,
  onAssign,
}: {
  assignedId: string | null;
  assignedName: string | null;
  viewerId: string;
  staff: StaffOption[];
  canAssign: boolean;
  busy: boolean;
  onClaim: () => void;
  onAssign: (userId: string | null) => void;
}) {
  const name = assignedId ? (assignedName ?? "Staff") : null;

  if (canAssign) {
    return (
      <div onClick={(e) => e.stopPropagation()} className="flex justify-center">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            {name ? (
              <RowCircleButton
                title={`${name} · reassign`}
                aria-label={`${name}, reassign`}
                disabled={busy}
                className="bg-foreground/15 text-foreground"
              >
                {adminInitials(name) || "?"}
              </RowCircleButton>
            ) : (
              <RowCircleButton title="Assign" aria-label="Assign" disabled={busy}>
                <Plus className="size-3.5" />
              </RowCircleButton>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>{name ? "Reassign" : "Assign to"}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {staff.length === 0 ? (
              <DropdownMenuItem disabled>No admins or brokers</DropdownMenuItem>
            ) : (
              staff.map((s) => {
                const current = s.userId === assignedId;
                return (
                  <DropdownMenuItem
                    key={s.userId}
                    disabled={busy || current}
                    onClick={() => onAssign(s.userId)}
                  >
                    <span className="truncate">
                      {s.name}
                      {s.userId === viewerId ? " (you)" : ""}
                    </span>
                    {current ? <CheckCircle2 className="ml-auto size-4 text-success" /> : null}
                  </DropdownMenuItem>
                );
              })
            )}
            {assignedId ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={busy} onClick={() => onAssign(null)}>
                  Unassign
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    );
  }

  if (assignedId === null) {
    return (
      <div onClick={(e) => e.stopPropagation()} className="flex justify-center">
        <Button
          variant="glass"
          size="sm"
          className="h-7 border-0 px-3 text-xs"
          disabled={busy}
          onClick={onClaim}
        >
          {busy ? "Claiming…" : "Claim"}
        </Button>
      </div>
    );
  }

  return (
    <p className="truncate text-center text-xs text-muted-foreground" title={name ?? undefined}>
      {assignedId === viewerId ? "You" : name}
    </p>
  );
}
