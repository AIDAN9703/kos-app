"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { setTeamAccess } from "@/features/users/user.actions";
import type { TeamAccess } from "@/features/users/user-roles.constants";
import { Button } from "@/shared/components/ui/button";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { teamSearchParams } from "../searchParams";
import type { TeamGrant } from "../team.types";
import { INVITE_CHOICES, TeamAccessChoice } from "./TeamAccessChoice";

/**
 * Add to workspace, from a person page (?grant=<userId>, super admins):
 * Invite's level cards for a login that already exists, so nobody retypes
 * its email. It says whether they'll be emailed (only a login that has
 * never signed in is), or why the login can't be given a level (a broker,
 * deactivated, already a workspace member), with only Close and a link
 * back to their page, where that is changed. Saves with setTeamAccess.
 */
export function TeamGrantSheet({ grant }: { grant: TeamGrant | null }) {
  const router = useRouter();
  const { toast } = useToast();
  const [grantId, setGrantId] = useQueryState("grant", teamSearchParams.grant);
  const target = grant && grant.userId === grantId ? grant : null;
  const [access, setAccess] = useState<TeamAccess | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    void setGrantId(null);
    setAccess(null);
    setError(null);
  };

  async function submit() {
    if (!target) return;
    setError(null);
    if (!access) {
      setError("Pick what they can open.");
      return;
    }
    setSaving(true);
    const result = await setTeamAccess(target.userId, access);
    setSaving(false);
    if (!result.success) {
      setError(result.error ?? "That didn't save.");
      return;
    }
    toast({ title: result.message ?? "Saved" });
    close();
    router.refresh();
  }

  return (
    <FormSheet
      open={target !== null}
      onOpenChange={(next) => (next ? undefined : close())}
      title="Add to workspace"
      description={target ? `${target.name}, ${target.email}` : undefined}
      size="lg"
      submitLabel="Give access"
      savingLabel="Saving…"
      saving={saving}
      hideSubmit={Boolean(target?.refusal)}
      error={error}
      onSubmit={() => void submit()}
    >
      {target?.refusal ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm leading-relaxed text-foreground">{target.refusal}</p>
          <Button asChild variant="glass" size="pill-sm">
            <Link href={`/admin/directory/${target.userId}`}>Open their page</Link>
          </Button>
        </div>
      ) : (
        <>
          <Field label="What can they open?" required>
            <TeamAccessChoice
              value={access}
              onChange={(next) => next !== "none" && setAccess(next)}
              options={INVITE_CHOICES}
              disabled={saving}
              required
            />
          </Field>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {target?.signedIn ? "They sign in as they do now." : "We'll email them how to sign in."}
          </p>
        </>
      )}
    </FormSheet>
  );
}
