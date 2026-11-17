"use client";

import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Loader2, Pencil } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { MoneyInput } from "@/shared/components/ui/money-input";
import { Textarea } from "@/shared/components/ui/textarea";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import type { ActionResponse } from "@/shared/lib/types/types";

export interface EditableFieldSpec {
  key: string;
  label: string;
  /** "money" is a MoneyInput: the leading $ and the decimal keypad. */
  type?: "text" | "email" | "tel" | "textarea" | "money";
  /** The phone's keyboard for a text input: "decimal" for a percent, "numeric" for a count. */
  inputMode?: ComponentProps<"input">["inputMode"];
  /** A short value (a number): a narrow input instead of the row's full width. */
  compact?: boolean;
  placeholder?: string;
  required?: boolean;
  /** Share a row with the next `half` field (city + state, for example). */
  half?: boolean;
}

interface EditableFieldProps {
  /** Row title, e.g. "Name". */
  label: string;
  /** One input, or several saved together. */
  fields: EditableFieldSpec[];
  values: Record<string, string | null | undefined>;
  /** Read-mode text; defaults to the non-empty values joined with commas. Line breaks show. */
  displayValue?: string | null;
  /** Read-mode words under the value, muted; a caller may color a part (an amber note). */
  description?: ReactNode;
  /** Shown under the inputs only while editing, e.g. what saving will do. */
  editDescription?: string;
  /** Extra read-mode content next to the value, e.g. a "Verified" chip. */
  aside?: ReactNode;
  /** The muted words with no value ("Not provided" unless said). */
  empty?: string;
  /** Shown without its pencil (UI-GUIDE, Read-only). */
  readOnly?: boolean;
  onSave: (values: Record<string, string | null>) => Promise<ActionResponse<null>>;
}

/**
 * Read-mode row with a pencil that flips into an inline form (the same
 * pencil as EditRow, so every page edits the same way). Used by the
 * customer's account settings and the admin user page; colors come from the
 * theme, so it fits both the site and the dark admin.
 * Saves go through a server action; field errors it returns are shown beside
 * the matching input, a general error above the buttons.
 *
 * A row whose one field has the row's own label ("Phone" in the Phone row)
 * says it once, over the input, so the open row doesn't repeat itself; a
 * field that says more ("Percent", "Handle") keeps its label under the
 * row's. A value with line breaks (an address, a note) reads on its lines.
 */
export function EditableField({
  label,
  fields,
  values,
  displayValue,
  description,
  editDescription,
  aside,
  empty = "Not provided",
  readOnly = false,
  onSave,
}: EditableFieldProps) {
  const { toast } = useToast();
  /** This row's own ids: two rows can edit a field of the same name on one page. */
  const rowId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  const currentDraft = () =>
    Object.fromEntries(fields.map((f) => [f.key, values[f.key] ?? ""])) as Record<string, string>;

  const begin = () => {
    setDraft(currentDraft());
    setError(null);
    setFieldErrors({});
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setError(null);
    setFieldErrors({});
  };

  const dirty = fields.some((f) => (draft[f.key] ?? "") !== (values[f.key] ?? ""));

  const save = async () => {
    const missing = fields.find((f) => f.required && !draft[f.key]?.trim());
    if (missing) {
      setFieldErrors({ [missing.key]: [`${missing.label} is required`] });
      return;
    }
    setSaving(true);
    setError(null);
    setFieldErrors({});
    const payload = Object.fromEntries(
      fields.map((f) => [f.key, draft[f.key]?.trim() || null])
    ) as Record<string, string | null>;
    const result = await onSave(payload);
    setSaving(false);
    if (result.success) {
      setEditing(false);
      toast({ title: "Saved", description: result.message ?? `${label} updated.` });
    } else {
      setError(result.error ?? "We couldn't save that. Please try again.");
      setFieldErrors(result.fieldErrors ?? {});
    }
  };

  const shown =
    displayValue ??
    fields
      .map((f) => values[f.key])
      .filter((v): v is string => Boolean(v))
      .join(", ");

  if (!editing) {
    return (
      <div className="flex items-start justify-between gap-4 border-b border-border py-4 last:border-b-0">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">{label}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <p
              className={cn(
                "min-w-0 text-[15px] break-words whitespace-pre-line",
                shown ? "text-foreground" : "text-muted-foreground"
              )}
            >
              {shown || empty}
            </p>
            {aside}
          </div>
          {description ? (
            <p className="mt-1 text-xs leading-5 text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {readOnly ? null : (
          <button
            type="button"
            onClick={begin}
            aria-label={`Edit ${label.toLowerCase()}`}
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </button>
        )}
      </div>
    );
  }

  // One field named like the row ("Phone" in the Phone row) is labelled once, by the row's label.
  const single = fields.length === 1 && fields[0].label.toLowerCase() === label.toLowerCase();
  // Pair consecutive `half` fields on one row.
  const rows: EditableFieldSpec[][] = [];
  for (let i = 0; i < fields.length; i += 1) {
    const field = fields[i];
    const next = fields[i + 1];
    if (field.half && next?.half) {
      rows.push([field, next]);
      i += 1;
    } else {
      rows.push([field]);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="border-b border-border py-4 last:border-b-0"
    >
      {single ? null : <p className="text-[13px] font-medium text-foreground/85">{label}</p>}
      <div className={cn("flex flex-col gap-4", !single && "mt-3")}>
        {rows.map((row) => (
          <div
            key={row.map((f) => f.key).join("+")}
            className={cn(row.length > 1 && "grid gap-4 sm:grid-cols-2")}
          >
            {row.map((field) => {
              const id = `${rowId}-${field.key}`;
              const fieldError = fieldErrors[field.key]?.[0];
              const shared = {
                id,
                value: draft[field.key] ?? "",
                placeholder: field.placeholder,
                disabled: saving,
                "aria-invalid": fieldError ? true : undefined,
                "aria-describedby": fieldError ? `${id}-message` : undefined,
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                  setDraft((d) => ({ ...d, [field.key]: e.target.value })),
              };
              return (
                <Field
                  key={field.key}
                  label={single ? label : field.label}
                  htmlFor={id}
                  required={field.required}
                  error={fieldError}
                >
                  {field.type === "textarea" ? (
                    <Textarea {...shared} rows={4} />
                  ) : field.type === "money" ? (
                    <MoneyInput {...shared} className={cn(field.compact && "max-w-32")} />
                  ) : (
                    <Input
                      {...shared}
                      type={field.type ?? "text"}
                      inputMode={field.inputMode}
                      className={cn(field.compact && "max-w-32")}
                    />
                  )}
                </Field>
              );
            })}
          </div>
        ))}
      </div>
      {description ? (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{description}</p>
      ) : null}
      {editDescription ? (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">{editDescription}</p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 flex items-center gap-2">
        <Button type="submit" size="pill-sm" disabled={saving || !dirty}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button type="button" size="pill-sm" variant="glass" onClick={cancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
