import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import type { UseCase } from "@/shared/lib/use-case";
import { OWNER_MEMBERS, type OwnerContactChange } from "../domain/staff-access";

const FIELD_WORDS: Record<OwnerContactChange["field"], string> = {
  email: "Contact email",
  phone: "Contact phone",
};

/**
 * The owner's Activity line: "Contact email changed from sam@old.com to
 * sam@new.com", "Contact phone added: +13055550172", "Contact email removed
 * (was sam@old.com)".
 */
export function ownerContactChangeSummary(change: OwnerContactChange): string {
  const what = FIELD_WORDS[change.field];
  if (change.from === null) return `${what} added: ${change.to ?? ""}`.trim();
  if (change.to === null) return `${what} removed (was ${change.from})`;
  return `${what} changed from ${change.from} to ${change.to}`;
}

/**
 * After the KOS team changed an owner's contact email or phone
 * (owner-accounts.data.ts, outside this transaction): each change on the
 * owner's timeline, with who made it and when (rule 13.1). While nobody is in
 * the Owner role the contact gets the owner's pay emails and texts
 * (contactGetsOwnerPay), so where that mail goes is on record.
 * `needsMembers`: the door needed owner:members for it, checked here again.
 */
export const recordOwnerContactChange: UseCase<
  { ownerAccountId: string; changes: OwnerContactChange[]; needsMembers: boolean },
  { logged: number }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { owner: ["edit"] });
  if (input.needsMembers) requireActorCan(ctx.actor, OWNER_MEMBERS);
  for (const change of input.changes) {
    const key = change.field === "email" ? "contactEmail" : "contactPhone";
    await logEvent(ctx, {
      ownerAccountId: input.ownerAccountId,
      type: EVENT_TYPES.OWNER_CONTACT_CHANGED,
      summary: ownerContactChangeSummary(change),
      before: { [key]: change.from },
      after: { [key]: change.to },
    });
  }
  return { logged: input.changes.length };
};
