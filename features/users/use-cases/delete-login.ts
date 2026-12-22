import { getBrokerOfUser } from "@/features/commissions/queries/brokers.reads";
import {
  lockBroker,
  lockBrokerForUser,
  removeBroker,
} from "@/features/commissions/queries/brokers.writes";
import { ON_OWNER_TEAM } from "@/features/customers/domain/guest-delete";
import { findCustomerByUser } from "@/features/customers/queries/customers.reads";
import { logEvent } from "@/features/history/log";
import { isBareInvite, TEAM_REFUSALS } from "@/features/team/domain/team";
import { findTeamLogin } from "@/features/team/queries/team.reads";
import {
  loginHasNoRecords,
  loginName,
  onOwnerTeam,
} from "@/features/users/queries/login-history.reads";
import { deleteLoginRow, lockLogin } from "@/features/users/queries/logins.writes";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan, type Actor } from "@/shared/lib/auth/actor";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import { AccessDenied, ConflictError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";

/**
 * Deleting a login (the person page's Delete), in one transaction: the
 * login is locked, checked, and deleted with its sessions and sign-in
 * methods (logins.writes.ts), so nothing written about them meanwhile is
 * lost with it. Its broker record, when it has nothing on it, is deleted
 * first: broker.user_id is set null when the login goes, which would leave a
 * record with no login behind.
 */

/** Who did it, as the log line's subject: the deleted person is gone. */
export function deletedBy(actor: Actor): string {
  if (actor.kind !== "STAFF") throw new AccessDenied("Only the KOS team can do that.");
  return actor.userId;
}

/**
 * Deletes the login if it may go: no history apart from `apartFromCustomer`
 * (their guest record, deleted in the same transaction), not on an owner's
 * team. Its empty broker record goes first, then the login. Returns that
 * record's id, or null.
 *
 * `bareInviteOnly` (Settings > Workspace members' Withdraw): the login must also still be
 * nothing but a team invite (isBareInvite: its level alone, never signed in,
 * not deactivated). A sign-in leaves only rows that go with the login, and a
 * role grant only a roles_changed event, which the history check doesn't
 * count, so this is read again here, under the lock.
 *
 * Lock order: the broker advisory lock and the broker record (a role grant
 * holds the advisory lock while it writes a record pointing at the login),
 * then the login's row (lockLogin), then the checks.
 */
export async function releaseLogin(
  ctx: Ctx,
  input: {
    userId: string;
    apartFromCustomer: string | null;
    history: string;
    bareInviteOnly?: boolean;
  }
): Promise<{ brokerId: string | null }> {
  // A role grant at the same moment would make the record this misses.
  await lockBrokerForUser(ctx.tx, input.userId);
  const record = await getBrokerOfUser(ctx.tx, input.userId);
  if (record) await lockBroker(ctx.tx, record.id);
  if (!(await lockLogin(ctx.tx, input.userId))) {
    throw new AccessDenied("That person doesn't exist.", 404);
  }
  if (input.bareInviteOnly) {
    // A sign-in or a role change waits on the lock, or was committed before it and is read here.
    const login = await findTeamLogin(ctx.tx, { id: input.userId });
    if (!login || !isBareInvite(login)) throw new ConflictError(TEAM_REFUSALS.withdraw);
  }
  const clean = await loginHasNoRecords(ctx.tx, input.userId, {
    apartFromCustomer: input.apartFromCustomer,
  });
  if (!clean) throw new ConflictError(input.history);
  if (await onOwnerTeam(ctx.tx, input.userId)) throw new ConflictError(ON_OWNER_TEAM);
  // Empty: loginHasNoRecords counts the record's commissions and clients.
  if (record) await removeBroker(ctx.tx, record.id);
  await deleteLoginRow(ctx.tx, input.userId);
  return { brokerId: record?.id ?? null };
}

/**
 * A login with no guest record, and its empty broker record: checked, both
 * deleted, and one person.deleted line on whoever did it (name only).
 * Returns the login's name. `bareInviteOnly`: Withdraw's extra check
 * (releaseLogin).
 */
export const deleteLogin: UseCase<
  { userId: string; bareInviteOnly?: boolean },
  { name: string }
> = async (ctx, input) => {
  requireActorCan(
    ctx.actor,
    { user: ["delete"] },
    // Staff are the KOS team: "the KOS team" is for a broker.
    ctx.actor.kind === "STAFF" && holdsAdminPortal(ctx.actor.roles)
      ? "Only an admin can delete a login."
      : "Only the KOS team can do that."
  );
  const by = deletedBy(ctx.actor);
  const name = await loginName(ctx.tx, input.userId);
  if (name === null) throw new AccessDenied("That person doesn't exist.", 404);
  // Their guest record goes with them by the guest record's rules (deleteGuest).
  if (await findCustomerByUser(ctx.tx, input.userId)) {
    throw new ConflictError("They have a guest record now: open their page again to delete it.");
  }
  const { brokerId } = await releaseLogin(ctx, {
    userId: input.userId,
    apartFromCustomer: null,
    history: input.bareInviteOnly
      ? TEAM_REFUSALS.withdraw
      : "This person has trips or history, so they can't be deleted. Deactivate them instead.",
    bareInviteOnly: input.bareInviteOnly,
  });
  await logEvent(ctx, {
    subjectUserId: by,
    type: EVENT_TYPES.PERSON_DELETED,
    summary: `Deleted ${name}`,
    data: { kind: "login", userId: input.userId, brokerId, name },
  });
  return { name };
};
