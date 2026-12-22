"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { setTeamAccess, setUserDeactivated } from "@/features/users/user.actions";
import { Button } from "@/shared/components/ui/button";
import { FormSheet } from "@/shared/components/FormSheet";
import { Field } from "@/shared/components/ui/field";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { TEAM_STATUS_LABELS } from "../domain/team";
import { teamSearchParams } from "../searchParams";
import type { TeamMember } from "../team.types";
import { MANAGE_CHOICES, TeamAccessChoice, type TeamChoice } from "./TeamAccessChoice";
import { TeamConfirm } from "./TeamConfirm";

/**
 * A member's Manage sheet (?member=<userId>, super admins): their level as
 * Invite's cards plus No admin access (they keep their account), saved
 * with setTeamAccess once something changes; Deactivate (asks first) or
 * Reactivate, never on yourself; and a link to their person page. On your
 * own login only Super admin can be picked. An older login that is a
 * broker too is told, beside Save, that saving turns Broker off. An id
 * that isn't a workspace member opens nothing.
 */
export function TeamMemberSheet({ members }: { members: TeamMember[] }) {
  const router = useRouter();
  const { toast } = useToast();
  const [memberId, setMemberId] = useQueryState("member", teamSearchParams.member);
  const member = members.find((m) => m.userId === memberId) ?? null;
  // The member the sheet last showed, so its words hold while it closes.
  const [last, setLast] = useState<TeamMember | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const [choice, setChoice] = useState<TeamChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  // A newly opened member starts from their own level.
  if (memberId !== openedFor) {
    setOpenedFor(memberId);
    if (member) {
      setLast(member);
      setChoice(member.access);
      setError(null);
    }
  }
  const shown = member ?? last;
  const close = () => void setMemberId(null);

  function done(result: ActionResponse<unknown>) {
    if (!result.success) {
      setError(result.error ?? "That didn't save.");
      return;
    }
    toast({ title: result.message ?? "Saved" });
    close();
    router.refresh();
  }

  async function save() {
    if (!shown || !choice) return;
    setError(null);
    setSaving(true);
    const result = await setTeamAccess(shown.userId, choice === "none" ? null : choice);
    setSaving(false);
    done(result);
  }

  const deactivate = (to: boolean) =>
    shown &&
    startTransition(async () => {
      const result = await setUserDeactivated(shown.userId, to);
      // A refusal shows in the sheet, so the confirm steps aside either way.
      setConfirmOpen(false);
      done(result);
    });

  // An older login that is a broker too: saving any level turns Broker off, so saving changes something.
  const dirty = shown !== null && choice !== null && (choice !== shown.access || shown.alsoBroker);
  const busy = saving || pending;

  return (
    <>
      <FormSheet
        open={member !== null}
        onOpenChange={(next) => (next ? undefined : close())}
        title={shown?.name ?? "Workspace member"}
        description={shown ? `${shown.email} · ${TEAM_STATUS_LABELS[shown.status]}` : undefined}
        size="lg"
        submitLabel="Save access"
        savingLabel="Saving…"
        saving={saving}
        submitDisabled={!dirty || pending}
        error={error}
        notice={
          shown?.alsoBroker
            ? "They're a broker too. Saving their access also turns off Broker."
            : null
        }
        onSubmit={() => void save()}
      >
        {shown?.isSelf ? (
          <p className="text-sm leading-relaxed text-muted-foreground">
            This is you. You can&apos;t take away your own super admin access.
          </p>
        ) : null}
        <Field label="What can they open?">
          <TeamAccessChoice
            value={choice}
            onChange={setChoice}
            options={MANAGE_CHOICES}
            locked={shown?.isSelf ? MANAGE_CHOICES.filter((c) => c !== "superadmin") : []}
            disabled={busy}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          {shown && !shown.isSelf ? (
            shown.status === "deactivated" ? (
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                disabled={busy}
                onClick={() => deactivate(false)}
              >
                Reactivate
              </Button>
            ) : (
              <Button
                type="button"
                variant="glass"
                size="pill-sm"
                disabled={busy}
                onClick={() => setConfirmOpen(true)}
              >
                Deactivate
              </Button>
            )
          ) : null}
          {shown ? (
            <Button asChild variant="glass" size="pill-sm">
              <Link href={`/admin/directory/${shown.userId}`}>
                {shown.isSelf ? "Open your page" : "Open their page"}
              </Link>
            </Button>
          ) : null}
        </div>
      </FormSheet>

      <TeamConfirm
        open={confirmOpen}
        words={
          shown && {
            title: `Deactivate ${shown.name}?`,
            description:
              "They're signed out and can't sign in. Their history stays, and you can reactivate them.",
            confirm: "Deactivate",
          }
        }
        pending={pending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => deactivate(true)}
      />
    </>
  );
}
