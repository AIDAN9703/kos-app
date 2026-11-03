import { ensureBrokerForUser } from "@/features/commissions/use-cases/ensure-broker-for-user";
import { retireBrokerForUser } from "@/features/commissions/use-cases/retire-broker-for-user";
import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { DEFAULT_ROLE, type Role } from "@/shared/lib/auth/permissions";
import type { UseCase } from "@/shared/lib/use-case";

const ROLE_LABELS: Record<Role, string> = {
  admin: "Admin",
  superadmin: "Super admin",
  broker: "Broker",
  captain: "Captain",
  crew: "Crew",
  customer: "Customer",
};

/** The roles that mean something: "customer" is only what's left when nothing else applies. */
const held = (roles: readonly Role[]) => [...new Set(roles)].filter((r) => r !== DEFAULT_ROLE).sort();

const named = (roles: Role[]) => roles.map((r) => ROLE_LABELS[r]).join(", ");

/**
 * After someone's roles were saved (Better Auth's admin API, outside this
 * transaction): the broker row when they now hold the broker role (out of
 * the pickers when the role was taken away), and the
 * change in the log (section 6, rule 13.1) with who did it, when, and the
 * roles before and after, on the person whose access changed. A save that
 * changed nothing logs nothing.
 */
export const recordRoleChange: UseCase<
  { userId: string; before: readonly Role[]; after: readonly Role[] },
  { changed: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { user: ["set-role"] });
  const before = held(input.before);
  const after = held(input.after);
  if (after.includes("broker")) await ensureBrokerForUser(ctx, { userId: input.userId });
  else if (before.includes("broker")) await retireBrokerForUser(ctx, { userId: input.userId });

  const added = after.filter((r) => !before.includes(r));
  const removed = before.filter((r) => !after.includes(r));
  if (added.length === 0 && removed.length === 0) return { changed: false };

  const parts = [
    added.length > 0 ? `added ${named(added)}` : null,
    removed.length > 0 ? `removed ${named(removed)}` : null,
  ].filter(Boolean);
  await logEvent(ctx, {
    subjectUserId: input.userId,
    type: EVENT_TYPES.ROLES_CHANGED,
    summary: `Roles changed: ${parts.join("; ")}`,
    before: { roles: before },
    after: { roles: after },
  });
  return { changed: true };
};
