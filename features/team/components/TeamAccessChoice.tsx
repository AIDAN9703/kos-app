"use client";

import { useRef, type KeyboardEvent } from "react";
import { ASSIGNABLE_ROLE_LABELS, type TeamAccess } from "@/features/users/user-roles.constants";
import { cn } from "@/shared/lib/utils/general-utils";
import { teamAccessOpens } from "../domain/team";

/** A card's choice: a level, or "none" (No admin access, the Manage sheet's sixth card). */
export type TeamChoice = TeamAccess | "none";

/**
 * The five levels in the order people are most often given them: Invite's
 * cards, and the Team page's Access levels list, so the two read alike.
 */
export const CARD_ORDER: readonly TeamAccess[] = [
  "admin",
  "ops",
  "finance",
  "marketing",
  "superadmin",
];

/** Invite's cards. */
export const INVITE_CHOICES: readonly TeamChoice[] = CARD_ORDER;

/** The Manage sheet's: Invite's, then taking the level away. */
export const MANAGE_CHOICES: readonly TeamChoice[] = [...INVITE_CHOICES, "none"];

function wordsOf(choice: TeamChoice): { label: string; description: string; opens: string | null } {
  if (choice === "none") {
    return {
      label: "No admin access",
      description: "They keep their KOS account but can't open the admin.",
      opens: null,
    };
  }
  const { label, description } = ASSIGNABLE_ROLE_LABELS[choice];
  return { label, description, opens: teamAccessOpens(choice) };
}

/**
 * The access level as radio cards (Settings > Team's sheets): each says
 * what the level can and can't see, and the pages it opens
 * (teamAccessOpens). A soft card with a round mark, neutral when picked
 * (gold is the sheet's button). Nothing is picked until
 * someone picks (`value` null). Arrow keys move between the cards.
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
        const words = wordsOf(choice);
        return (
          <button
            key={choice}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={choice === tabStop ? 0 : -1}
            disabled={off}
            onClick={() => onChange(choice)}
            className={cn(
              "flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left ring-1 ring-inset transition-colors disabled:opacity-50",
              on
                ? "bg-foreground/10 ring-foreground/30"
                : "bg-glass-inset ring-glass-border enabled:hover:bg-foreground/5"
            )}
          >
            <span
              aria-hidden
              className={cn(
                "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors",
                on ? "border-foreground" : "border-muted-foreground/60"
              )}
            >
              {on ? <span className="size-2 rounded-full bg-foreground" /> : null}
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-foreground">{words.label}</span>
              <span className="block text-xs leading-relaxed text-muted-foreground">
                {words.description}
              </span>
              {words.opens ? (
                <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                  {words.opens}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
