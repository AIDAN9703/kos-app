import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import { mailableEmail } from "@/shared/lib/utils/people-display";
import type { UseCase } from "@/shared/lib/use-case";
import type { LoginDetailChange } from "../user.types";

const LABELS: Record<LoginDetailChange["field"], string> = {
  email: "Email",
  phone: "Phone",
  name: "Name",
};

/**
 * A value as the line reads it: a phone as the person page shows it, "none"
 * for nothing, and for a stand-in login address too (the page says "No email
 * on file" for one).
 */
function shown(field: LoginDetailChange["field"], value: string | null): string {
  if (field === "email") return mailableEmail(value) ?? "none";
  if (!value) return "none";
  return field === "phone" ? formatPhoneNumberForDisplay(value) || value : value;
}

/**
 * "Email changed from a@x.com to b@x.com (not confirmed yet); Phone changed
 * from none to +1 (305) 555-0142". A changed email is unconfirmed until they
 * type the code it gets, and only then do trip emails move to it.
 */
export function loginDetailsSummary(changes: readonly LoginDetailChange[]): string {
  return changes
    .map((c) => {
      const line = `${LABELS[c.field]} changed from ${shown(c.field, c.was)} to ${shown(c.field, c.now)}`;
      return c.field === "email" ? `${line} (not confirmed yet)` : line;
    })
    .join("; ");
}

/**
 * After staff changed a login's email, phone or name on the person page
 * (userService.updateDetails, outside this transaction): the change in the
 * log with who did it and when, on the person, as recordDeactivation logs a
 * deactivation. The email is the one they sign in with and, for a guest,
 * where trip emails go once they confirm it, so a change to it is on record
 * before they do. A save that changed nothing logs nothing.
 */
export const recordLoginDetailsChange: UseCase<
  { userId: string; changes: readonly LoginDetailChange[] },
  { changed: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { user: ["update"] });
  if (input.changes.length === 0) return { changed: false };
  await logEvent(ctx, {
    subjectUserId: input.userId,
    type: EVENT_TYPES.LOGIN_DETAILS_CHANGED,
    summary: loginDetailsSummary(input.changes),
    before: Object.fromEntries(input.changes.map((c) => [c.field, c.was])),
    after: Object.fromEntries(input.changes.map((c) => [c.field, c.now])),
  });
  return { changed: true };
};
