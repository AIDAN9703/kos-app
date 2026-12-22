"use client";

import { useId, useRef, type KeyboardEvent } from "react";
import { PersonRoleChip } from "@/features/people/components/PersonRoleChips";
import type { TeamAccess } from "@/features/users/user-roles.constants";
import { cn } from "@/shared/lib/utils/general-utils";
import { LEVEL_CARD_ORDER } from "../domain/team";
import { AccessLevelLists } from "./AccessLevelLists";

/** A card's choice: a level, or "none" (No admin access, the Manage sheet's sixth card). */
export type TeamChoice = TeamAccess | "none";

/**
 * Invite's cards (and Add to workspace's): the five levels with Super admin
 * last (LEVEL_CARD_ORDER), unlike the Access levels panel beside the list.
 */
export const INVITE_CHOICES: readonly TeamChoice[] = LEVEL_CARD_ORDER;

/** The Manage sheet's: Invite's, then taking the level away. */
export const MANAGE_CHOICES: readonly TeamChoice[] = [...INVITE_CHOICES, "none"];

/**
 * The access level as radio cards (Settings > Workspace members' sheets):
 * each card is the level's colored badge with its Can and Can't lists under
 * it (AccessLevelLists), or No admin access with its one line. A soft card
 * with a round mark, neutral when picked (gold is the sheet's button).
 * Nothing is picked until someone picks (`value` null).
 *
 * The radio is the button holding the mark and the badge, so its name is
 * the level; the lists sit beside it in the card (a list can't go inside a
 * button) and describe it (aria-describedby). The button's ::after covers
 * the card, so a click anywhere on it picks. Arrow keys move between the
 * cards.
 */
export function TeamAccessChoice({
  value,
  onChange,
  options,
  disabled = false,
  locked = [],
  label = "What can they open?",
  required = false,
}: {
  value: TeamChoice | null;
  onChange: (next: TeamChoice) => void;
  options: readonly TeamChoice[];
  disabled?: boolean;
  /** Cards that can't be picked (your own login: all but Super admin). */
  locked?: readonly TeamChoice[];
  /** The group's name for screen readers. */
  label?: string;
  /** A level must be picked before the sheet saves. */
  required?: boolean;
}) {
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const open = options.filter((o) => !locked.includes(o));
  // The card Tab lands on: the picked one, else the first that can be picked.
  const tabStop = value && open.includes(value) ? value : open[0];

  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step || disabled || open.length === 0) return;
    e.preventDefault();
    const at = open.indexOf(value && open.includes(value) ? value : open[0]);
    const next = open[(at + step + open.length) % open.length];
    onChange(next);
    refs.current[options.indexOf(next)]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-required={required || undefined}
      className="grid gap-2"
      onKeyDown={move}
    >
      {options.map((choice, i) => {
        const on = value === choice;
        const off = disabled || locked.includes(choice);
        const about = `${base}-${choice}`;
        return (
          <div
            key={choice}
            className={cn(
              "relative rounded-2xl px-4 py-3 ring-1 ring-inset transition-colors",
              on ? "bg-foreground/10 ring-foreground/30" : "bg-glass-inset ring-glass-border",
              !on && !off && "hover:bg-foreground/5",
              off && "opacity-50"
            )}
          >
            <button
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              aria-describedby={about}
              tabIndex={choice === tabStop ? 0 : -1}
              disabled={off}
              onClick={() => onChange(choice)}
              className="flex items-center gap-3 text-left outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              <span
                aria-hidden
                className={cn(
                  "grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors",
                  on ? "border-foreground" : "border-muted-foreground/60"
                )}
              >
                {on ? <span className="size-2 rounded-full bg-foreground" /> : null}
              </span>
              {choice === "none" ? (
                <span className="text-sm font-medium text-foreground">No admin access</span>
              ) : (
                <PersonRoleChip role={choice} />
              )}
            </button>
            <div className="mt-2 pl-[30px]">
              {choice === "none" ? (
                <p id={about} className="text-xs leading-relaxed text-muted-foreground">
                  They keep their KOS account but can&apos;t open the admin.
                </p>
              ) : (
                <AccessLevelLists access={choice} id={about} />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
