"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryState } from "nuqs";
import { dayWords } from "@/features/people/components/people-presentation";
import { PersonRoleChip } from "@/features/people/components/PersonRoleChips";
import { resendTeamInvite, withdrawTeamInvite } from "@/features/users/user.actions";
import { TEAM_ACCESS } from "@/features/users/user-roles.constants";
import { GlassColumns, GlassPanel } from "@/shared/admin/components/glass";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { teamSearchParams } from "../searchParams";
import type { TeamMember, TeamPageVM } from "../team.types";
import { AccessLevelLists } from "./AccessLevelLists";
import { InviteToTeamSheet } from "./InviteToTeamSheet";
import { TeamConfirm } from "./TeamConfirm";
import { TeamGrantSheet } from "./TeamGrantSheet";
import { TeamMemberSheet } from "./TeamMemberSheet";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "2 open trips · 1 open lead" for someone who takes trips; null with none of either. */
function workWords(m: TeamMember): string | null {
  if (!m.takesTrips) return null;
  const parts = [
    m.openTrips > 0 ? plural(m.openTrips, "open trip") : null,
    m.openLeads > 0 ? plural(m.openLeads, "open lead") : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * One hairline row: who, then their level (and Broker on an older login that
 * is both) and what a manager can do. The status is said once, by the list
 * the row sits in (Members, Invited, Deactivated) and an invite's line.
 * Manage isn't on your own row: your name opens your page.
 */
function MemberRow({
  m,
  now,
  canManage,
  busy,
  onManage,
  onResend,
  onWithdraw,
}: {
  m: TeamMember;
  now: Date;
  canManage: boolean;
  busy: boolean;
  onManage: () => void;
  onResend: () => void;
  onWithdraw: () => void;
}) {
  const work = m.status === "active" ? workWords(m) : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
      <div className="min-w-0 flex-1 basis-48">
        <p className="truncate text-sm font-medium text-foreground">
          <Link
            href={`/admin/directory/${m.userId}`}
            className="underline-offset-4 hover:underline"
          >
            {m.name}
          </Link>
          {m.isSelf ? (
            <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>
          ) : null}
        </p>
        <p className="truncate text-xs text-muted-foreground">{m.email}</p>
        {m.status === "invited" ? (
          <p className="text-xs text-warning">
            Hasn&apos;t signed in yet · invited {dayWords(m.addedAt, now)}
            {m.addedBy ? ` by ${m.addedBy}` : ""}
          </p>
        ) : work ? (
          <p className="text-xs text-muted-foreground">{work}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <PersonRoleChip role={m.access} />
        {m.alsoBroker ? <PersonRoleChip role="broker" /> : null}
        {canManage && m.status === "invited" ? (
          <>
            <Button
              variant="glass"
              size="pill-sm"
              disabled={busy}
              onClick={onResend}
              aria-label={`Resend invite to ${m.email}`}
            >
              Resend invite
            </Button>
            {m.canWithdraw ? (
              <Button
                variant="glass"
                size="pill-sm"
                disabled={busy}
                onClick={onWithdraw}
                aria-label={`Withdraw invite to ${m.email}`}
              >
                Withdraw
              </Button>
            ) : null}
          </>
        ) : null}
        {canManage && !m.isSelf ? (
          <Button
            variant="glass"
            size="pill-sm"
            disabled={busy}
            onClick={onManage}
            aria-label={`Manage ${m.name}`}
          >
            Manage
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The five levels, for everyone who reads the page, most access first
 * (TEAM_ACCESS; the Invite cards put Super admin last): each its colored
 * badge, with what it can and can't do under it, between hairlines. It
 * needs no data, so the loading screen draws it too.
 */
export function AccessLevels() {
  return (
    <GlassPanel title="Access levels">
      <ul className="flex flex-col divide-y divide-glass-border">
        {TEAM_ACCESS.map((access) => (
          <li key={access} className="flex flex-col items-start gap-2 py-4 first:pt-0 last:pb-0">
            <PersonRoleChip role={access} />
            <AccessLevelLists access={access} />
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}

/**
 * Settings > Workspace members' body (PORTALS 3.5), in the owner portal
 * Team panel's shape: Members (who signed in, then an Invited list of who
 * hasn't, with Resend invite and Withdraw on the row), Deactivated when
 * anyone is, and the access levels beside them. Managers (super admins) get
 * Manage on every row but their own and the sheets: Invite member
 * (?invite=1), a member (?member=) and Add to workspace (?grant=). Everyone
 * else reads the same rows, under a Read-only note.
 */
export function TeamScreen({ team }: { team: TeamPageVM }) {
  const router = useRouter();
  const { toast } = useToast();
  const [, setMember] = useQueryState("member", teamSearchParams.member);
  const [pending, startTransition] = useTransition();
  // Who the Withdraw confirm is for stays set after it closes, so its words hold while it fades.
  const [withdrawing, setWithdrawing] = useState<TeamMember | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const now = new Date();

  const active = team.members.filter((m) => m.status === "active");
  const invited = team.members.filter((m) => m.status === "invited");
  const gone = team.members.filter((m) => m.status === "deactivated");

  function run(work: () => Promise<ActionResponse<unknown>>, after?: () => void): void {
    startTransition(async () => {
      const result = await work();
      after?.();
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      if (result.message) toast({ title: result.message });
      router.refresh();
    });
  }

  const row = (m: TeamMember) => (
    <MemberRow
      key={m.userId}
      m={m}
      now={now}
      canManage={team.canManage}
      busy={pending}
      onManage={() => void setMember(m.userId)}
      onResend={() => run(() => resendTeamInvite(m.userId))}
      onWithdraw={() => {
        setWithdrawing(m);
        setConfirmOpen(true);
      }}
    />
  );
  const list = (rows: TeamMember[], more = false) => (
    <ul
      className={cn(
        "-mx-5 divide-y divide-glass-border border-t border-glass-border",
        more && "border-b"
      )}
    >
      {rows.map(row)}
    </ul>
  );

  return (
    <>
      {/* 7/5, so each level's two lists have room for a line apiece (members/loading.tsx too). */}
      <GlassColumns split="7/5" sideLabel="Access levels" side={<AccessLevels />}>
        <GlassPanel
          title="Members"
          aside={
            team.canManage ? null : (
              <span className="text-[13px] text-muted-foreground">Read-only</span>
            )
          }
        >
          {active.length > 0 ? list(active, invited.length > 0) : null}
          {invited.length > 0 ? (
            <div className="flex flex-col gap-1">
              <p className="text-[13px] font-medium text-muted-foreground">Invited</p>
              {list(invited)}
            </div>
          ) : null}
        </GlassPanel>
        {gone.length > 0 ? <GlassPanel title="Deactivated">{list(gone)}</GlassPanel> : null}
      </GlassColumns>

      {team.canManage ? (
        <>
          <InviteToTeamSheet />
          <TeamGrantSheet grant={team.grant} />
          <TeamMemberSheet members={team.members} />
          <TeamConfirm
            open={confirmOpen}
            words={
              withdrawing && {
                title: `Withdraw the invite to ${withdrawing.email}?`,
                description:
                  "Their login is deleted, so the email stops working. You can invite them again.",
                confirm: "Withdraw",
              }
            }
            pending={pending}
            onCancel={() => setConfirmOpen(false)}
            onConfirm={() =>
              withdrawing &&
              run(
                () => withdrawTeamInvite(withdrawing.userId),
                () => setConfirmOpen(false)
              )
            }
          />
        </>
      ) : null}
    </>
  );
}
