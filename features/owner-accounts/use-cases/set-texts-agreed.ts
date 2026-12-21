import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import { OWNER_MEMBERS } from "../domain/staff-access";
import { clearOwnerSmsConsent, setOwnerSmsConsent } from "../queries/owner-accounts.writes";

/**
 * "Agreed to texts" on the owner face (PORTALS 7.3, 9.7): staff tick it after
 * a call, with today's date, or untick it. Ticking again keeps the first
 * date, and a STOP the owner texted stays until they text START (the carrier
 * blocks the number till then), so the asks still go by email only.
 * Staff with owner:edit; logged on the owner's timeline. `needsMembers`: the
 * door needed owner:members for it (while nobody is in the Owner role, the
 * texts show the pay), checked here again.
 */
export const setOwnerTextsAgreed: UseCase<
  { ownerAccountId: string; agreed: boolean; needsMembers?: boolean },
  { changed: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { owner: ["edit"] });
  if (input.needsMembers) requireActorCan(ctx.actor, OWNER_MEMBERS);
  const changed = input.agreed
    ? await setOwnerSmsConsent(ctx.tx, input.ownerAccountId, ctx.now)
    : await clearOwnerSmsConsent(ctx.tx, input.ownerAccountId);
  if (changed) {
    await logEvent(ctx, {
      ownerAccountId: input.ownerAccountId,
      type: EVENT_TYPES.CONSENT_CHANGED,
      summary: input.agreed ? "Agreed to texts, ticked after a call" : "Agreed to texts unticked",
      contactMethod: "SMS",
      after: { smsConsentAt: input.agreed ? ctx.now : null },
    });
  }
  return { changed };
};
