import { logEvent } from "@/features/history/log";
import {
  hasUnsubscribed,
  isOwnYes,
  PROFILE_CONSENT_SOURCE,
} from "@/features/marketing/domain/mailable";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorCan, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { CustomerRow, NewCustomer } from "../customer.types";
import * as customerWrites from "../queries/customers.writes";

type ConsentKind = "MARKETING_EMAIL" | "SMS";

/**
 * Who may change a customer's consent: staff with customer:edit, the guest for
 * their own customer, and Stripe, cron and the system (the door checked them).
 * Marketing email is the mailing list's too: staff with marketing:send (the
 * Marketing level) may change it, for an unsubscribe or an import. Texts stay
 * with customer:edit.
 */
function assertMayChangeCustomer(ctx: Ctx, customer: CustomerRow, kind: ConsentKind): void {
  switch (ctx.actor.kind) {
    case "STAFF":
      if (kind === "MARKETING_EMAIL" && actorCan(ctx.actor, { marketing: ["send"] })) return;
      requireActorCan(ctx.actor, { customer: ["edit"] });
      return;
    case "GUEST":
      if (customer.userId !== ctx.actor.userId) throw new AccessDenied(undefined, 404);
      return;
    case "OWNER":
      throw new AccessDenied();
    default:
      return;
  }
}

/**
 * How much a yes to marketing email counts for. The profile's News switch
 * says the most: it alone puts someone who works with KOS on the list. The
 * news form is the person's own act too. Anything else (an import, a booking,
 * staff) is only a note of when and how: it lifts nothing.
 */
function yesWeight(source: string | null): 0 | 1 | 2 {
  if (source === PROFILE_CONSENT_SOURCE) return 2;
  return isOwnYes(source) ? 1 : 0;
}

/**
 * A yes or a no to marketing email, as a customer patch (rule 14.2). Nobody
 * needs a yes on record to get it, so a yes matters in two cases: after an
 * unsubscribe, which only the person's own yes lifts, and for someone who
 * works with KOS. A yes on record gives way only to one that says more.
 */
function marketingPatch(
  c: CustomerRow,
  given: boolean,
  source: string,
  now: Date,
  byStaff: boolean
): Partial<NewCustomer> | null {
  const out = hasUnsubscribed(c);
  // The unsubscribe is recorded; a yes from before stays as the record of when and how.
  if (!given) return out ? null : { marketingUnsubscribedAt: now };
  const weight = byStaff ? 0 : yesWeight(source);
  const onRecord = c.marketingConsentAt !== null && !out;
  if (out ? weight === 0 : onRecord && yesWeight(c.marketingConsentSource) >= weight) return null;
  return { marketingConsentAt: now, marketingConsentSource: source, marketingUnsubscribedAt: null };
}

/** The consent change as a customer patch, or null when nothing changes. */
function consentPatch(
  c: CustomerRow,
  kind: ConsentKind,
  given: boolean,
  source: string,
  ctx: Ctx
): Partial<NewCustomer> | null {
  const now = ctx.now;
  if (kind === "MARKETING_EMAIL") {
    return marketingPatch(c, given, source, now, ctx.actor.kind === "STAFF");
  }
  if (given) {
    return c.smsConsentAt !== null ? null : { smsConsentAt: now, smsConsentSource: source };
  }
  // A STOP reply is recordSmsKeyword's job. This is consent withdrawn some other way.
  return c.smsConsentAt === null ? null : { smsConsentAt: null, smsConsentSource: null };
}

/** The history line. A no to marketing email reads as Resend's own unsubscribes do. */
function summaryOf(kind: ConsentKind, given: boolean): string {
  if (kind === "SMS") return `Texts: consent ${given ? "given" : "withdrawn"}`;
  return given ? "Marketing email: consent given" : "Marketing email: unsubscribed";
}

/**
 * Applies a consent change to a customer locked in this transaction, with its
 * event. No access check: findOrCreateCustomer records the consent a form gave
 * for the contact on it.
 */
export async function applyConsent(
  ctx: Ctx,
  customer: CustomerRow,
  change: { kind: ConsentKind; given: boolean; source: string }
): Promise<boolean> {
  const source = change.source.trim();
  if (change.given && !source) throw new InvalidFields({ source: ["Say how consent was given."] });
  const patch = consentPatch(customer, change.kind, change.given, source, ctx);
  if (!patch) return false;
  await customerWrites.updateCustomer(ctx.tx, customer.id, { ...patch, updatedAt: ctx.now });

  const before = Object.fromEntries(
    Object.keys(patch).map((k) => [k, customer[k as keyof CustomerRow] ?? null])
  );
  await logEvent(ctx, {
    customerId: customer.id,
    type: EVENT_TYPES.CONSENT_CHANGED,
    summary: summaryOf(change.kind, change.given),
    before,
    after: patch,
    data: { kind: change.kind, given: change.given, source: source || null },
  });
  return true;
}

/**
 * Records marketing or SMS consent, given or withdrawn, with where it came from
 * (rules 14.1, 14.2). Giving consent again changes nothing. An SMS opt-out
 * (STOP) is left alone: only START clears it. A marketing unsubscribe is left
 * alone too, unless the yes is the person's own act: the News switch in their
 * profile or the news form (isOwnYes), and never from staff.
 */
export const recordConsent: UseCase<
  { customerId: string; kind: ConsentKind; given: boolean; source: string },
  void
> = async (ctx, input) => {
  const customer = await customerWrites.lockCustomer(ctx.tx, input.customerId);
  assertMayChangeCustomer(ctx, customer, input.kind);
  await applyConsent(ctx, customer, input);
};
