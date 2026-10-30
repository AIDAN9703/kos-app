"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ActionResponse } from "@/shared/lib/types/types";

/** The first thing a failed save says: a field's message, else the general one. */
export function saveError(result: ActionResponse<unknown>): string {
  return (
    Object.values(result.fieldErrors ?? {}).flat()[0] ??
    result.error ??
    "We couldn't save that. Please try again."
  );
}

/**
 * One editable row, the way every staff and owner page edits a record (the
 * boat page, the trip page, the owner's boats): the label, the value on the
 * right and a pencil; the pencil opens the row's own inputs in place, and
 * Save sends just that row. Its error shows on the row, and "Saved" for a
 * moment after. The same read, edit, save as EditableField, for values that
 * aren't plain text (pickers, switches, lists, times).
 *
 * `edit` gets the draft and a setter; `onSave` gets the draft and returns
 * the action's response. `stacked` puts the value under the label, for long
 * text and lists.
 */
export function EditRow<T>({
  label,
  value,
  initial,
  edit,
  onSave,
  stacked = false,
  readOnly = false,
  aside,
  onSaved,
  editLabel,
}: {
  label: string;
  value: ReactNode;
  initial: T;
  edit: (draft: T, set: (next: T) => void) => ReactNode;
  onSave: (draft: T) => Promise<ActionResponse<unknown>>;
  stacked?: boolean;
  readOnly?: boolean;
  /** Read-mode content after the value, e.g. a chip. */
  aside?: ReactNode;
  /** After a save went through, with what was saved. */
  onSaved?: (draft: T) => void;
  /** The pencil's name, when "Edit {label}" doesn't read well. */
  editLabel?: string;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<T | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save() {
    if (draft === null) return;
    setSaving(true);
    setError(null);
    // A request that fails outright (offline, a stale action) is a failed save, not a stuck row.
    const result = await onSave(draft).catch(
      (): ActionResponse<unknown> => ({
        success: false,
        error: "We couldn't save that. Please try again.",
      })
    );
    setSaving(false);
    if (!result.success) {
      setError(saveError(result));
      return;
    }
    setDraft(null);
    onSaved?.(draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    router.refresh();
  }

  if (draft !== null) {
    return (
      <form
        className="flex flex-col gap-3 border-b border-glass-border py-3 last:border-b-0"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="text-[13px] font-medium text-foreground">{label}</p>
        {edit(draft, setDraft)}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-2">
          <Button type="submit" size="pill-sm" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : "Save"}
          </Button>
          <Button
            type="button"
            size="pill-sm"
            variant="glass"
            disabled={saving}
            onClick={() => {
              setDraft(null);
              setError(null);
            }}
          >
            Cancel
          </Button>
        </div>
      </form>
    );
  }

  const editButton = readOnly ? null : (
    <button
      type="button"
      onClick={() => setDraft(initial)}
      aria-label={editLabel ?? `Edit ${label.toLowerCase()}`}
      className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground"
    >
      <Pencil className="size-3.5" />
    </button>
  );
  const savedNote = saved ? (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-success">
      <Check className="size-3.5" />
      Saved
    </span>
  ) : null;

  if (stacked) {
    return (
      <div className="flex flex-col gap-1.5 border-b border-glass-border py-2.5 last:border-b-0">
        <div className="flex min-h-8 items-center justify-between gap-2">
          <span className="text-[13px] text-muted-foreground">{label}</span>
          <span className="flex items-center gap-2">
            {savedNote}
            {editButton}
          </span>
        </div>
        <div className="min-w-0 text-sm text-foreground">{value}</div>
        {aside}
      </div>
    );
  }
  return (
    <InfoRow
      label={label}
      value={
        <>
          {savedNote}
          <span className="min-w-0">{value}</span>
          {aside}
        </>
      }
      action={editButton}
      slot={!readOnly}
    />
  );
}

/**
 * A row's read-only look, for facts that aren't edited with a pencil (a
 * picker that works in place, a ⋯ menu): the label on the left, the value on
 * the right, then `action` where EditRow puts its pencil. Rows line up with
 * EditRow's. On a phone the label takes only its own width (up to the same
 * w-28), so a boat's name or a time has room to stay on one line; values are
 * right-aligned, so the rows still line up. With no `action`, the row keeps
 * the pencil's room so it lines up with rows that have one; `slot={false}`
 * (a panel nobody can edit here) lets the value reach the panel's edge.
 */
export function InfoRow({
  label,
  value,
  action,
  slot = true,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  action?: ReactNode;
  /** Keep room for a pencil when there's no `action`; false in a read-only panel. */
  slot?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex min-h-12 items-center gap-3 border-b border-glass-border py-1.5 last:border-b-0",
        className
      )}
    >
      <span className="max-w-28 shrink-0 text-[13px] text-muted-foreground sm:w-28">{label}</span>
      <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 text-right text-sm font-semibold text-foreground">
        {value}
      </span>
      {action ?? (slot ? <span className="size-8 shrink-0" aria-hidden /> : null)}
    </div>
  );
}

/**
 * A labelled input inside an open row: a Field (the label over the control,
 * then a hint or the error), under the name rows have always used. Give the
 * control an id and pass it as `htmlFor`; without one the label wraps the
 * control, so a click on it still lands in the input.
 */
export function RowField({
  label,
  htmlFor,
  hint,
  error,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  if (htmlFor || hint || error) {
    return (
      <Field label={label} htmlFor={htmlFor} hint={hint} error={error} className={className}>
        {children}
      </Field>
    );
  }
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <span className="text-[13px] font-medium text-foreground/85">{label}</span>
      {children}
    </label>
  );
}
