"use client";

import { Check } from "lucide-react";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  ASSIGNABLE_ROLES,
  ASSIGNABLE_ROLE_LABELS,
  type AssignableRole,
} from "@/features/users/user-roles.constants";

/**
 * The admin / broker checklist (Add person, the Access row): a soft card per
 * role with a round check, neutral when on (gold is the form's button).
 */
export function RoleToggles({
  value,
  onChange,
  disabled,
  label,
}: {
  value: AssignableRole[];
  onChange: (next: AssignableRole[]) => void;
  disabled?: boolean;
  /** Names the checklist for screen readers, e.g. "Access". */
  label?: string;
}) {
  return (
    <div role="group" aria-label={label} className="grid gap-2">
      {ASSIGNABLE_ROLES.map((role) => {
        const on = value.includes(role);
        return (
          <button
            key={role}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((r) => r !== role) : [...value, role])}
            disabled={disabled}
            className={cn(
              "flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left ring-1 ring-inset transition-colors disabled:opacity-50",
              on
                ? "bg-foreground/10 ring-foreground/30"
                : "bg-glass-inset ring-glass-border hover:bg-foreground/5"
            )}
          >
            <span
              aria-hidden
              className={cn(
                "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors",
                on
                  ? "border-foreground bg-foreground text-background"
                  : "border-muted-foreground/60"
              )}
            >
              {on ? <Check className="size-3" strokeWidth={3} /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">
                {ASSIGNABLE_ROLE_LABELS[role].label}
              </span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
                {ASSIGNABLE_ROLE_LABELS[role].description}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
