import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";

/**
 * After a login was deactivated or reactivated (Better Auth's admin API,
 * outside this transaction): the change in the log (section 6, rule 13.1)
 * with who did it and when, on the person whose access changed, as
 * recordRoleChange logs roles. A save that changed nothing (already
 * deactivated, or already active) logs nothing.
 */
export const recordDeactivation: UseCase<
  { userId: string; wasDeactivated: boolean; deactivated: boolean },
  { changed: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { user: ["ban"] });
  if (input.wasDeactivated === input.deactivated) return { changed: false };
  await logEvent(ctx, {
    subjectUserId: input.userId,
    type: input.deactivated ? EVENT_TYPES.USER_DEACTIVATED : EVENT_TYPES.USER_REACTIVATED,
    summary: input.deactivated
      ? "Deactivated: signed out everywhere and can't sign in"
      : "Reactivated: can sign in again",
    before: { deactivated: input.wasDeactivated },
    after: { deactivated: input.deactivated },
  });
  return { changed: true };
};
