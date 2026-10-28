"use client";

import { useState } from "react";
import { Loader2, Pencil } from "lucide-react";
import { RoleToggles } from "@/features/users/components/RoleToggles";
import { ASSIGNABLE_ROLES, type AssignableRole } from "@/features/users/user-roles.constants";
import { setUserAccess, updateUserDetails } from "@/features/users/user.actions";
import type { AdminUserAccount } from "@/features/users/user.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { EditableField } from "@/shared/components/EditableField";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Role } from "@/shared/lib/auth/permissions";
import type { PersonPageVM } from "../people.types";
import { longDate } from "./people-presentation";
import { ReadOnlyRow, VerifiedChip } from "./PersonRows";

const SIGN_IN_LABELS: Record<string, string> = {
  credential: "Email and password",
  google: "Google",
};
const ACCESS_LABELS: Record<AssignableRole, string> = { admin: "Admin", broker: "Broker" };

/** Admin and broker access, edited in place with the pencil like the other rows. Captain and crew come from the ⋯ menu. */
function AccessRow({
  userId,
  roles,
  canEdit,
}: {
  userId: string;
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
  const shown = assigned.map((r) => ACCESS_LABELS[r]).join(" · ");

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
      <div className="flex items-start justify-between gap-4 border-b border-border py-4">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">Access</p>
          <p
            className={
              shown
                ? "mt-0.5 text-[15px] text-foreground"
                : "mt-0.5 text-[15px] text-muted-foreground"
            }
          >
            {shown || "None: the website only"}
          </p>
        </div>
        {canEdit ? (
          <button
            type="button"
            onClick={() => {
              setDraft(assigned);
              setError(null);
              setEditing(true);
            }}
            aria-label="Edit access"
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <Pencil className="size-3.5" />
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="border-b border-border py-4">
      <p className="text-[13px] font-medium text-foreground/85">Access</p>
      <div className="mt-3">
        <RoleToggles label="Access" value={draft} onChange={setDraft} disabled={saving} />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Changes apply on their next click.</p>
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 flex items-center gap-2">
        <Button size="pill-sm" onClick={save} disabled={saving || !dirty}>
          {saving ? <Loader2 className="animate-spin" /> : null}
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button size="pill-sm" variant="glass" onClick={() => setEditing(false)} disabled={saving}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/**
 * Their login: the email they sign in with (when it isn't already the
 * details' email), how they sign in, two-step sign-in and their access.
 * Password emails, captain and crew, and deactivating are in the ⋯ menu.
 */
export function PersonLogin({
  person,
  account,
}: {
  person: PersonPageVM;
  account: AdminUserAccount;
}) {
  const save = (values: Record<string, string | null>) => updateUserDetails(account.id, values);
  const isStaff = account.roles.includes("admin") || account.roles.includes("broker");

  return (
    <GlassPanel title="Login" className="gap-0 px-5 pb-1">
      {person.customer && person.can.editLogin ? (
        <EditableField
          label="Signs in with"
          fields={[{ key: "email", label: "Email", type: "email", required: true }]}
          values={{ email: account.email }}
          aside={<VerifiedChip verified={account.emailVerified} />}
          editDescription="They'll get a link to confirm the new address."
          onSave={save}
        />
      ) : null}
      <ReadOnlyRow label="How they sign in">
        {account.signInMethods.length > 0 ? (
          account.signInMethods.map((m) => SIGN_IN_LABELS[m] ?? m).join(" · ")
        ) : (
          <span className="text-muted-foreground">
            Not set up yet: they haven&apos;t chosen a password
          </span>
        )}
      </ReadOnlyRow>
      {isStaff ? (
        <ReadOnlyRow label="Two-step sign-in">
          {account.twoFactorEnabled ? "On" : <span className="font-medium text-warning">Off</span>}
        </ReadOnlyRow>
      ) : null}
      <AccessRow userId={account.id} roles={account.roles} canEdit={person.can.setRoles} />
      <ReadOnlyRow label="Joined">{longDate(account.createdAt)}</ReadOnlyRow>
    </GlassPanel>
  );
}
