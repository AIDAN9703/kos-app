"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Loader2, Pencil } from "lucide-react";
import {
  ASSIGNABLE_ROLE_LABELS,
  BROKER_DESCRIPTION,
  teamAccessOf,
} from "@/features/users/user-roles.constants";
import { setBrokerAccess } from "@/features/users/user.actions";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { Role } from "@/shared/lib/auth/permissions";
import { ADMIN_MEMBERS_HREF } from "@/shared/lib/constants/navigation-data";
import { cn } from "@/shared/lib/utils/general-utils";
import { PersonRoleChip } from "./PersonRoleChips";
import { ReadOnlyRow } from "./PersonRows";

/**
 * Login details' first row: what their login opens besides the website.
 * - A workspace member: their level's colored badge (Broker's beside it on
 *   an older login that is both), then "Workspace member" (Settings >
 *   Workspace members changes it; a super admin gets "Change access", which
 *   opens their Manage sheet there).
 * - Anyone else: "Broker" or "No admin or broker access". A super admin's
 *   pencil opens one on/off card for Broker, with Save and Cancel, the way
 *   EditableField opens (setBrokerAccess: a broker record made or retired).
 *   For a login that isn't a broker or deactivated, "Add to workspace"
 *   opens Workspace members' sheet for this login (no retyping their email). A
 *   deactivated login gets the pencil only while it is a broker, to turn
 *   Broker off: it can't be turned on for someone who can't sign in.
 * Captain and crew are in the ⋯ menu, an owner's team on the owner page.
 * Only a super admin changes any of it (team:manage); anyone else reads it.
 */
export function PersonAccess({
  userId,
  firstName,
  roles,
  deactivated,
  canEdit,
}: {
  userId: string;
  firstName: string;
  roles: Role[];
  deactivated: boolean;
  canEdit: boolean;
}) {
  const { toast } = useToast();
  const broker = roles.includes("broker");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(broker);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const level = teamAccessOf(roles);
  if (level) {
    return (
      <ReadOnlyRow
        label="Access"
        action={
          canEdit ? (
            <Button asChild variant="glass" size="pill-sm" className="shrink-0">
              <Link href={`${ADMIN_MEMBERS_HREF}?member=${userId}`}>Change access</Link>
            </Button>
          ) : null
        }
      >
        <span className="flex flex-wrap items-center gap-1.5">
          <PersonRoleChip role={level} />
          {/* An older login that is a broker too. */}
          {broker ? <PersonRoleChip role="broker" /> : null}
          <span className="text-sm text-muted-foreground">Workspace member</span>
        </span>
      </ReadOnlyRow>
    );
  }

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await setBrokerAccess(userId, draft);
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
          // A deactivated login that isn't a broker has nothing to change here.
          canEdit && (broker || !deactivated) ? (
            <div className="flex shrink-0 items-center gap-1.5">
              {!broker && !deactivated ? (
                <Button asChild variant="glass" size="pill-sm">
                  <Link href={`${ADMIN_MEMBERS_HREF}?grant=${userId}`}>Add to workspace</Link>
                </Button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setDraft(broker);
                  setError(null);
                  setEditing(true);
                }}
                aria-label="Edit broker access"
                title="Edit broker access"
                className="grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
              >
                <Pencil className="size-3.5" />
              </button>
            </div>
          ) : null
        }
      >
        {broker ? "Broker" : "No admin or broker access"}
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
        Whether {firstName} is a broker. Captain and crew are in the ⋯ menu; workspace members are
        in Settings &gt; Workspace members.
      </p>
      <button
        type="button"
        aria-pressed={draft}
        onClick={() => setDraft((on) => !on)}
        disabled={saving}
        className={cn(
          "mt-3 flex w-full items-start gap-3 rounded-2xl px-4 py-3 text-left ring-1 ring-inset transition-colors disabled:opacity-50",
          draft
            ? "bg-foreground/10 ring-foreground/30"
            : "bg-glass-inset ring-glass-border hover:bg-foreground/5"
        )}
      >
        <span
          aria-hidden
          className={cn(
            "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors",
            draft ? "border-foreground bg-foreground text-background" : "border-muted-foreground/60"
          )}
        >
          {draft ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-foreground">
            {ASSIGNABLE_ROLE_LABELS.broker.label}
          </span>
          <span className="block text-xs leading-relaxed text-muted-foreground">
            {BROKER_DESCRIPTION}
          </span>
        </span>
      </button>
      <p className="mt-2 text-xs leading-5 text-muted-foreground">
        Changes apply on their next click.
      </p>
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
      <div className="mt-4 flex items-center gap-2">
        <Button type="submit" size="pill-sm" disabled={saving || draft === broker}>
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
