"use client";

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { RoleToggles } from "@/features/users/components/RoleToggles";
import { ASSIGNABLE_ROLES, type AssignableRole } from "@/features/users/user-roles.constants";
import { setUserAccess } from "@/features/users/user.actions";
import { Button } from "@/shared/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/shared/components/ui/popover";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Role } from "@/shared/lib/auth/permissions";

/**
 * The pencil after a person's role chips: their admin and broker access,
 * edited where the roles show, so the page says them once. Opens the
 * checklist with its own Save and Cancel; captain and crew come from the ⋯
 * menu. The page refreshes after a save (setUserAccess revalidates).
 */
export function PersonAccess({
  userId,
  firstName,
  roles,
}: {
  userId: string;
  firstName: string;
  roles: Role[];
}) {
  const { toast } = useToast();
  const assigned = roles.filter((r): r is AssignableRole =>
    (ASSIGNABLE_ROLES as readonly Role[]).includes(r)
  );
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<AssignableRole[]>(assigned);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = draft.length !== assigned.length || draft.some((r) => !assigned.includes(r));

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await setUserAccess(userId, draft);
    setSaving(false);
    if (result.success) {
      setOpen(false);
      toast({ title: "Saved", description: result.message });
    } else {
      setError(result.error ?? "Couldn't change their access.");
    }
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        if (next) {
          setDraft(assigned);
          setError(null);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Edit access"
          title="Edit access"
          className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-glass-strong hover:text-foreground data-[state=open]:bg-glass-strong data-[state=open]:text-foreground"
        >
          <Pencil className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3">
        <div>
          <p className="text-sm font-semibold text-foreground">Access</p>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
            What {firstName} can open. Captain and crew are in the ⋯ menu.
          </p>
        </div>
        <RoleToggles label="Access" value={draft} onChange={setDraft} disabled={saving} />
        <p className="text-xs text-muted-foreground">
          {draft.length === 0 ? "None: the website only. " : null}Changes apply on their next click.
        </p>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        <div className="flex items-center gap-2">
          <Button size="pill-sm" onClick={save} disabled={saving || !dirty}>
            {saving ? <Loader2 className="animate-spin" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
          <Button size="pill-sm" variant="glass" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
