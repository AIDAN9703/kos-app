import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import { OWNER_MEMBERS } from "../domain/staff-access";
import { OWNER_ROLE_LABELS } from "../owner-accounts.constants";
import type { OwnerAccountRole } from "../owner-accounts.types";

/** A change to an owner's team the KOS team made, or a KOS team login joining one. */
export type OwnerTeamChange =
  | { kind: "invited"; email: string; role: OwnerAccountRole }
  | {
      kind: "role_changed";
      userId: string;
      name: string;
      from: OwnerAccountRole;
      to: OwnerAccountRole;
    }
  | { kind: "removed"; userId: string; name: string; role: OwnerAccountRole }
  | { kind: "joined"; userId: string; name: string; role: OwnerAccountRole };

const label = (role: OwnerAccountRole) => OWNER_ROLE_LABELS[role].label;

/**
 * The owner's Activity line: "Invited sam@bayview.com as Owner", "Kim Lee
 * changed from Manager to Owner", "Removed Kim Lee (Owner)", "Ana Ruiz (a
 * KOS team login) joined as Owner".
 */
export function ownerTeamChangeSummary(change: OwnerTeamChange): string {
  switch (change.kind) {
    case "invited":
      return `Invited ${change.email} as ${label(change.role)}`;
    case "role_changed":
      return `${change.name} changed from ${label(change.from)} to ${label(change.to)}`;
    case "removed":
      return `Removed ${change.name} (${label(change.role)})`;
    case "joined":
      return `${change.name} (a KOS team login) joined as ${label(change.role)}`;
  }
}

/**
 * After the KOS team invited someone to an owner, changed a member's role or
 * took someone out (owner-accounts.data.ts, outside this transaction), or a
 * login that opens
 * the admin portal joined an owner: the change on the owner's timeline with
 * who did it and when (rule 13.1). The Owner role sees the owner's money, so
 * who was made one, or taken out, is on record. `needsMembers`: the door
 * needed owner:members for it (memberChangeNeedsOwnerMembers), checked here again. A
 * join is logged as the login that joined (the door checked who let them
 * in). A role "change" to the same role logs nothing.
 */
export const recordOwnerTeamChange: UseCase<
  { ownerAccountId: string; change: OwnerTeamChange; needsMembers: boolean },
  { logged: boolean }
> = async (ctx, input) => {
  const { change } = input;
  if (change.kind === "joined") requireActorCan(ctx.actor, { portal: ["admin"] });
  else requireActorCan(ctx.actor, { owner: ["edit"] });
  if (input.needsMembers) requireActorCan(ctx.actor, OWNER_MEMBERS);
  if (change.kind === "role_changed" && change.from === change.to) return { logged: false };

  const summary = ownerTeamChangeSummary(change);
  switch (change.kind) {
    case "invited":
      await logEvent(ctx, {
        ownerAccountId: input.ownerAccountId,
        type: EVENT_TYPES.OWNER_MEMBER_INVITED,
        summary,
        data: { email: change.email, role: change.role },
      });
      break;
    case "role_changed":
      await logEvent(ctx, {
        ownerAccountId: input.ownerAccountId,
        type: EVENT_TYPES.OWNER_MEMBER_ROLE_CHANGED,
        summary,
        before: { role: change.from },
        after: { role: change.to },
        data: { userId: change.userId },
      });
      break;
    case "removed":
      await logEvent(ctx, {
        ownerAccountId: input.ownerAccountId,
        type: EVENT_TYPES.OWNER_MEMBER_REMOVED,
        summary,
        before: { role: change.role },
        data: { userId: change.userId },
      });
      break;
    case "joined":
      await logEvent(ctx, {
        ownerAccountId: input.ownerAccountId,
        type: EVENT_TYPES.OWNER_MEMBER_JOINED,
        summary,
        data: { userId: change.userId, role: change.role },
      });
      break;
  }
  return { logged: true };
};
