"use client";

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { RoleToggles } from "@/features/users/components/RoleToggles";
import {
  ASSIGNABLE_ROLES,
  departmentLabel,
  type AssignableRole,
} from "@/features/users/user-roles.constants";
import { setUserAccess } from "@/features/users/user.actions";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Role } from "@/shared/lib/auth/permissions";
import { ReadOnlyRow } from "./PersonRows";

/**
 * "Super admin and broker", "Admin", "Broker", "Operations" (Finance,
 * Marketing: each stands alone), or "No staff or broker access" with none.
 */
function accessWords(roles: readonly AssignableRole[]): string {
  const department = departmentLabel(roles);
  if (department) return department;
  const broker = roles.includes("broker");
  // A super admin is an admin too.
  if (!roles.includes("admin")) return broker ? "Broker" : "No staff or broker access";
  const admin = roles.includes("superadmin") ? "Super admin" : "Admin";
  return broker ? `${admin} and broker` : admin;
}

/**
 * Login details' first row: their staff role (Admin, Super admin,
 * Operations, Finance, Marketing) and broker access. Its
 * pencil opens the checklist in the row, with Save and Cancel, the way
 * EditableField opens; captain and crew come from the ⋯ menu, an owner's
 * team from the owner page. Only a super admin edits it (team:manage);
 * anyone else reads it. The page refreshes after a save (setUserAccess
 * revalidates).
 */
export function PersonAccess({
  userId,
  firstName,
  roles,
  canEdit,
}: {
  userId: string;
  firstName: string;
  roles: Role[];
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const assigned = roles.filter((r): r is AssignableRole =>
    (ASSIGNABLE_ROLES as readonly Role[]).includes(r)
  );
  const [editing, setEditing] = useState(false);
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
      setEditing(false);
      toast({ title: "Saved", description: result.message });
    } else {
      setError(result.error ?? "Couldn't change their access.");
    }
  };

  if (!editing) {
    return (
      <ReadOnlyRow
        label="Access"
        action={
          canEdit ? (
            <button
              type="button"
              onClick={() => {
                setDraft(assigned);
                setError(null);
                setEditing(true);
              }}
              aria-label="Edit access"
              title="Edit access"
              className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
            >
              <Pencil className="size-3.5" />
            </button>
          ) : null
        }
      >
        {accessWords(assigned)}
      </ReadOnlyRow>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className="border-b border-border py-4 last:border-b-0"
    >
      <p className="text-[13px] font-medium text-foreground/85">Access</p>
      <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
        What {firstName} can open. Captain and crew are in the ⋯ menu.
      </p>
      <div className="mt-3">
        <RoleToggles value={draft} onChange={setDraft} disabled={saving} />
      </div>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        {draft.length === 0 ? "None: the website only. " : null}Changes apply on their next click.
      </p>
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 flex items-center gap-2">
        <Button type="submit" size="pill-sm" disabled={saving || !dirty}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button
          type="button"
          size="pill-sm"
          variant="glass"
          onClick={() => setEditing(false)}
          disabled={saving}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
