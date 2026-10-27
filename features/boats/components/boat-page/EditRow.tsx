"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ActionResponse } from "@/shared/lib/types/types";

/** The first thing a failed save says: a field's message, else the general one. */
export function saveError(result: ActionResponse<unknown>): string {
  return Object.values(result.fieldErrors ?? {}).flat()[0] ?? result.error ?? "We couldn't save that. Please try again.";
}

/**
 * One row of the boat page (PORTALS 9.8), in its glass row editing: the
 * label, the value on the right and Edit; Edit opens the row's own inputs in
 * place, and Save sends just that row. Its error shows on the row, and
 * "Saved" for a moment after. The same read, edit, save as EditableField on
 * the person page, for values that aren't plain text (pickers, switches,
 * lists, times).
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
    const result = await onSave(draft);
    setSaving(false);
    if (!result.success) {
      setError(saveError(result));
      return;
    }
    setDraft(null);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    router.refresh();
  }

  if (draft !== null) {
    return (
      <form
        className="flex flex-col gap-3 border-b border-glass-border px-1 py-3 last:border-b-0"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="text-[13px] font-medium text-foreground">{label}</p>
        {edit(draft, setDraft)}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" className="rounded-full px-4" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="rounded-full"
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
      aria-label={`Edit ${label.toLowerCase()}`}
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
      <div className="flex flex-col gap-1.5 border-b border-glass-border py-2.5 pl-1 last:border-b-0">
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
    <div className="flex min-h-12 items-center gap-3 border-b border-glass-border py-1.5 pl-1 last:border-b-0">
      <span className="w-28 shrink-0 text-[13px] text-muted-foreground">{label}</span>
      <span className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2 text-right">
        {savedNote}
        <span className="min-w-0 text-sm font-semibold text-foreground">{value}</span>
        {aside}
      </span>
      {editButton ?? <span className="size-8 shrink-0" aria-hidden />}
    </div>
  );
}

/** A labelled input inside an open row. */
export function RowField({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
