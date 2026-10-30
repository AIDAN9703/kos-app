"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, Send, X } from "lucide-react";
import { dayWords } from "@/features/people/components/people-presentation";
import { GlassPanel } from "@/shared/admin/components/glass";
import { SegmentedPills } from "@/shared/admin/filters";
import { Button } from "@/shared/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/components/ui/dialog";
import { Field } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import { useToast } from "@/shared/lib/hooks/use-toast";
import type { ActionResponse } from "@/shared/lib/types/types";
import { cn } from "@/shared/lib/utils/general-utils";
import { OWNER_ROLE_LABELS } from "../owner-accounts.constants";
import type { OwnerAccountRole, OwnerTeam } from "../owner-accounts.types";

/** What the panel can do; each page passes its own (admin or the owner portal). */
export interface TeamActions {
  invite: (input: { email: string; role: OwnerAccountRole }) => Promise<ActionResponse<boolean>>;
  resend: (inviteId: string) => Promise<ActionResponse<boolean>>;
  cancel: (inviteId: string) => Promise<ActionResponse<void>>;
  setRole: (memberId: string, role: OwnerAccountRole) => Promise<ActionResponse<void>>;
  remove: (memberId: string) => Promise<ActionResponse<void>>;
}

const ROLES = (Object.keys(OWNER_ROLE_LABELS) as OwnerAccountRole[]).map((r) => ({
  value: r,
  label: OWNER_ROLE_LABELS[r].label,
}));

/** The member or invite a confirm is open for. */
type Confirming =
  | { kind: "member"; id: string; name: string }
  | { kind: "invite"; id: string; email: string };

/**
 * The people in an owner and the invites still open, as hairline rows. With
 * `canManage`, invite, change roles (Owner or Manager pills) and remove;
 * without it, read-only. Removing someone or withdrawing an invite asks first.
 * `readOnly` is an admin's "Open as owner": the same read-only rows, and the
 * title row says so. `memberHrefBase` makes each name a link to that path plus
 * their user id (the admin's person page); text, since a server page passes it.
 */
export function TeamPanel({
  team,
  actions,
  canManage: mayManage,
  readOnly = false,
  currentUserId,
  suggestedEmail,
  title = "People",
  memberHrefBase,
}: {
  team: OwnerTeam;
  actions: TeamActions;
  canManage: boolean;
  readOnly?: boolean;
  /** Labels the signed-in person "You". */
  currentUserId?: string;
  /** Prefills the invite (the owner's contact email when nobody has joined). */
  suggestedEmail?: string | null;
  title?: string;
  /** "/admin/people/": each name links to their person page. */
  memberHrefBase?: string;
}) {
  const canManage = mayManage && !readOnly;
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  // Who the confirm is for stays set after it closes, so its words hold while it fades out.
  const [confirming, setConfirming] = useState<Confirming | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [email, setEmail] = useState(team.members.length === 0 ? (suggestedEmail ?? "") : "");
  const [role, setRole] = useState<OwnerAccountRole>(
    team.members.length === 0 ? "OWNER" : "MANAGER"
  );
  const now = new Date();

  function ask(about: Confirming) {
    setConfirming(about);
    setConfirmOpen(true);
  }

  function run<T>(work: () => Promise<ActionResponse<T>>, after?: () => void) {
    startTransition(async () => {
      const result = await work();
      if (!result.success) {
        toast({ title: "That didn't work", description: result.error, variant: "destructive" });
        return;
      }
      if (result.message) toast({ title: result.message });
      after?.();
      router.refresh();
    });
  }

  return (
    <GlassPanel
      title={title}
      aside={readOnly ? <span className="text-[13px] text-muted-foreground">Read-only</span> : null}
    >
      {team.members.length === 0 && team.invites.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nobody has joined yet. Invite the owner so they can see their boats and charters.
        </p>
      ) : null}

      {team.members.length > 0 ? (
        // The hairline under the last row only when something follows it (read-only, nothing may).
        <ul
          className={cn(
            "-mx-5 divide-y divide-glass-border border-t border-glass-border",
            (team.invites.length > 0 || canManage) && "border-b"
          )}
        >
          {team.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="truncate text-sm font-medium text-foreground">
                  {memberHrefBase ? (
                    <Link
                      href={`${memberHrefBase}${m.userId}`}
                      className="underline-offset-4 hover:underline"
                    >
                      {m.name}
                    </Link>
                  ) : (
                    m.name
                  )}
                  {m.userId === currentUserId ? (
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">(you)</span>
                  ) : null}
                </p>
                {/* The date on its own line, so a long email never pushes it off or splits the line. */}
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
                <p className="text-xs text-muted-foreground">Joined {dayWords(m.since, now)}</p>
              </div>
              {canManage ? (
                <div className="flex items-center gap-1.5">
                  <SegmentedPills
                    label={`Role for ${m.name}`}
                    size="sm"
                    options={ROLES}
                    value={m.role}
                    // Locked while a change saves.
                    disabled={pending}
                    onChange={(next) => {
                      if (!pending && next !== m.role) run(() => actions.setRole(m.id, next));
                    }}
                  />
                  <Button
                    variant="glass"
                    size="icon-round"
                    aria-label={`Remove ${m.name}`}
                    disabled={pending}
                    onClick={() => ask({ kind: "member", id: m.id, name: m.name })}
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              ) : (
                <span className="text-[13px] text-muted-foreground">
                  {OWNER_ROLE_LABELS[m.role].label}
                </span>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      {team.invites.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="text-[13px] font-medium text-muted-foreground">Invited</p>
          <ul
            className={cn(
              "-mx-5 divide-y divide-glass-border border-t border-glass-border",
              canManage && "border-b"
            )}
          >
            {team.invites.map((inv) => {
              const expired = inv.expiresAt < now;
              return (
                <li key={inv.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="truncate text-sm text-foreground">{inv.email}</p>
                    <p className="text-xs text-muted-foreground">
                      {OWNER_ROLE_LABELS[inv.role].label} ·{" "}
                      {expired ? (
                        <span className="font-medium text-warning">expired</span>
                      ) : (
                        `sent ${dayWords(inv.sentAt, now)}, open until ${dayWords(inv.expiresAt, now)}`
                      )}
                    </p>
                  </div>
                  {canManage ? (
                    <div className="flex gap-1.5">
                      <Button
                        variant="glass"
                        size="pill-sm"
                        disabled={pending}
                        onClick={() => run(() => actions.resend(inv.id))}
                      >
                        Resend
                      </Button>
                      <Button
                        variant="glass"
                        size="pill-sm"
                        disabled={pending}
                        onClick={() => ask({ kind: "invite", id: inv.id, email: inv.email })}
                      >
                        Withdraw
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {canManage ? (
        <form
          className="flex flex-col gap-3 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            run(
              () => actions.invite({ email, role }),
              () => {
                setEmail("");
                setRole("MANAGER");
              }
            );
          }}
        >
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
            <Field label="Invite by email" htmlFor="team-invite-email">
              <Input
                id="team-invite-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
              />
            </Field>
            <Field label="As">
              <SegmentedPills
                label="Invite as"
                className="self-start"
                options={ROLES}
                value={role}
                onChange={setRole}
              />
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-56 text-xs leading-relaxed text-muted-foreground">
              {OWNER_ROLE_LABELS[role].label}: {OWNER_ROLE_LABELS[role].description}
            </p>
            {/* Glass until there's an address to send to: a disabled gold pill reads as muddy olive. */}
            <Button
              type="submit"
              size="pill"
              variant={email ? "default" : "glass"}
              disabled={pending || !email}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              Send invite
            </Button>
          </div>
        </form>
      ) : null}

      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => !open && !pending && setConfirmOpen(false)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {confirming?.kind === "invite"
                ? `Withdraw the invite to ${confirming.email}?`
                : `Remove ${confirming?.name}?`}
            </DialogTitle>
            <DialogDescription>
              {confirming?.kind === "invite"
                ? "The link in their email stops working. You can invite them again later."
                : "They can no longer open this owner's portal. You can invite them again later."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="glass"
              size="pill"
              onClick={() => setConfirmOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="pill"
              disabled={pending}
              onClick={() => {
                if (!confirming) return;
                const { id } = confirming;
                run(
                  () => (confirming.kind === "invite" ? actions.cancel(id) : actions.remove(id)),
                  () => setConfirmOpen(false)
                );
              }}
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              {confirming?.kind === "invite" ? "Withdraw" : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </GlassPanel>
  );
}
