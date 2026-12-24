import { logEvent } from "@/features/history/log";
import { hasUnsubscribed, isOwnYes } from "@/features/marketing/domain/mailable";
import { OFFER_TEXTS_AGREEMENT } from "@/features/marketing/domain/text-words";
import { normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorCan, requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import type { CustomerRow, NewCustomer } from "../customer.types";
import * as customerWrites from "../queries/customers.writes";

/** SMS is trip texts (rule 14.1); SMS_MARKETING is offers by text (rule 14.9), never the same yes. */
export type ConsentKind = "MARKETING_EMAIL" | "SMS" | "SMS_MARKETING";

/**
 * Who may change a customer's consent: staff with customer:edit, the guest for
 * their own customer, and Stripe, cron and the system (the door checked them).
 * Marketing email and offers by text are the mailing list's too: staff with
 * marketing:send (the Marketing level) may change the first, for an unsubscribe
 * or an import, and turn the second off. Trip texts stay with customer:edit.
 */
function assertMayChangeCustomer(ctx: Ctx, customer: CustomerRow, kind: ConsentKind): void {
  switch (ctx.actor.kind) {
    case "STAFF":
      if (kind !== "SMS" && actorCan(ctx.actor, { marketing: ["send"] })) return;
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
 * A yes or a no to marketing email, as a customer patch (rule 14.2). Nobody
 * needs a yes on record to get it, so a yes matters in two cases: after an
 * unsubscribe, and for someone who works with KOS. Only `own` counts in
 * either: the person themselves, signed in, at their profile's News switch
 * (isOwnYes). Any other yes (the news form, an import, a booking, staff) is
 * only a note of when and how, for someone with none on record.
 */
function marketingPatch(
  c: CustomerRow,
  given: boolean,
  source: string,
  now: Date,
  own: boolean
): Partial<NewCustomer> | null {
  const out = hasUnsubscribed(c);
  // The unsubscribe is recorded; a yes from before stays as the record of when and how.
  if (!given) return out ? null : { marketingUnsubscribedAt: now };
  if (out && !own) return null;
  const onRecord = c.marketingConsentAt !== null && !out;
  if (onRecord && (!own || isOwnYes(c.marketingConsentSource))) return null;
  return { marketingConsentAt: now, marketingConsentSource: source, marketingUnsubscribedAt: null };
}

/**
 * A yes or a no to offers by text, for one number. A yes for another number replaces the one on
 * record: the last phone someone gave us themselves is the one they want offers on.
 */
function offerTextsPatch(
  c: CustomerRow,
  change: ConsentChange,
  now: Date
): Partial<NewCustomer> | null {
  if (!change.given) return c.marketingSmsConsentAt === null ? null : customerWrites.NO_OFFER_TEXTS;
  const phone = normalizePhone(change.phone ?? c.phone);
  if (!phone) return null;
  if (c.marketingSmsConsentAt !== null && c.marketingSmsConsentPhone === phone) return null;
  return {
    marketingSmsConsentAt: now,
    marketingSmsConsentSource: change.source,
    marketingSmsConsentPhone: phone,
  };
}

interface ConsentChange {
  kind: ConsentKind;
  given: boolean;
  source: string;
  /** Offers by text: the number typed beside the box. Without one, the one on record. */
  phone?: string | null;
  /** Offers by text: the words beside the box or switch, when they aren't the forms' own. */
  agreedTo?: string;
}

/** The consent change as a customer patch, or null when nothing changes. */
function consentPatch(
  c: CustomerRow,
  change: ConsentChange,
  ctx: Ctx
): Partial<NewCustomer> | null {
  const { kind, given, source } = change;
  const now = ctx.now;
  if (kind === "SMS_MARKETING") return offerTextsPatch(c, change, now);
  if (kind === "MARKETING_EMAIL") {
    return marketingPatch(c, given, source, now, ctx.actor.kind === "GUEST" && isOwnYes(source));
  }
  if (given) {
    return c.smsConsentAt !== null ? null : { smsConsentAt: now, smsConsentSource: source };
  }
  // A STOP reply is recordSmsKeyword's job. This is consent withdrawn some other way.
  return c.smsConsentAt === null ? null : { smsConsentAt: null, smsConsentSource: null };
}

/** The history line. A no to marketing email reads as Resend's own unsubscribes do. */
function summaryOf(kind: ConsentKind, given: boolean): string {
  if (kind === "SMS") return `Trip SMS: consent ${given ? "given" : "withdrawn"}`;
  if (kind === "SMS_MARKETING") return `Marketing SMS: ${given ? "consent given" : "unsubscribed"}`;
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
  change: ConsentChange
): Promise<boolean> {
  const source = change.source.trim();
  if (change.given && !source) throw new InvalidFields({ source: ["Say how consent was given."] });
  const patch = consentPatch(customer, { ...change, source }, ctx);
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
    data: {
      kind: change.kind,
      given: change.given,
      source: source || null,
      // The words they ticked: what a carrier, or a court, asks to see.
      ...(change.kind === "SMS_MARKETING" &&
        change.given && { agreedTo: change.agreedTo ?? OFFER_TEXTS_AGREEMENT }),
    },
  });
  return true;
}

/**
 * Records marketing or SMS consent, given or withdrawn, with where it came from
 * (rules 14.1, 14.2). Giving consent again changes nothing. An SMS opt-out
 * (STOP) is left alone: only START clears it. A marketing unsubscribe is left
 * alone too, whatever put it there, unless the yes is the person's own act:
 * the News switch in their profile, signed in (isOwnYes). Never from staff,
 * and never from a form on the website, which can't tell who is typing. A yes
 * to offers by text (rule 14.9) is only ever someone's own: staff can turn it
 * off, never on.
 */
export const recordConsent: UseCase<
  { customerId: string; kind: ConsentKind; given: boolean; source: string },
  void
> = async (ctx, input) => {
  const customer = await customerWrites.lockCustomer(ctx.tx, input.customerId);
  assertMayChangeCustomer(ctx, customer, input.kind);
  if (input.kind === "SMS_MARKETING" && input.given && ctx.actor.kind === "STAFF") {
    throw new AccessDenied("Only the customer can sign up for marketing SMS.");
  }
  await applyConsent(ctx, customer, input);
};
