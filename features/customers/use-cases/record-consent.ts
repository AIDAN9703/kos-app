import { logEvent } from "@/features/history/log";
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

/** Marketing counts as given when consent is newer than any unsubscribe (rule 14.2). */
export function hasMarketingConsent(
  c: Pick<CustomerRow, "marketingConsentAt" | "marketingUnsubscribedAt">
): boolean {
  return (
    c.marketingConsentAt !== null &&
    (c.marketingUnsubscribedAt === null || c.marketingUnsubscribedAt < c.marketingConsentAt)
  );
}

/** The consent change as a customer patch, or null when nothing changes. */
function consentPatch(
  c: CustomerRow,
  kind: ConsentKind,
  given: boolean,
  source: string,
  now: Date
): Partial<NewCustomer> | null {
  if (kind === "MARKETING_EMAIL") {
    if (given) {
      return hasMarketingConsent(c)
        ? null
        : {
            marketingConsentAt: now,
            marketingConsentSource: source,
            marketingUnsubscribedAt: null,
          };
    }
    // Withdrawn: the unsubscribe is recorded; the consent stays as the record of when and how.
    return hasMarketingConsent(c) ||
      (c.marketingConsentAt === null && c.marketingUnsubscribedAt === null)
      ? { marketingUnsubscribedAt: now }
      : null;
  }
  if (given) {
    return c.smsConsentAt !== null ? null : { smsConsentAt: now, smsConsentSource: source };
  }
  // A STOP reply is recordSmsKeyword's job. This is consent withdrawn some other way.
  return c.smsConsentAt === null ? null : { smsConsentAt: null, smsConsentSource: null };
}

const LABEL: Record<ConsentKind, string> = { MARKETING_EMAIL: "Marketing email", SMS: "Texts" };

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
  const patch = consentPatch(customer, change.kind, change.given, source, ctx.now);
  if (!patch) return false;
  await customerWrites.updateCustomer(ctx.tx, customer.id, { ...patch, updatedAt: ctx.now });

  const before = Object.fromEntries(
    Object.keys(patch).map((k) => [k, customer[k as keyof CustomerRow] ?? null])
  );
  await logEvent(ctx, {
    customerId: customer.id,
    type: EVENT_TYPES.CONSENT_CHANGED,
    summary: `${LABEL[change.kind]}: consent ${change.given ? "given" : "withdrawn"}`,
    before,
    after: patch,
    data: { kind: change.kind, given: change.given, source: source || null },
  });
  return true;
}

/**
 * Records marketing or SMS consent, given or withdrawn, with where it came from
 * (rules 14.1, 14.2). Giving consent again changes nothing; an SMS opt-out
 * (STOP) is left alone: only START clears it.
 */
export const recordConsent: UseCase<
  { customerId: string; kind: ConsentKind; given: boolean; source: string },
  void
> = async (ctx, input) => {
  const customer = await customerWrites.lockCustomer(ctx.tx, input.customerId);
  assertMayChangeCustomer(ctx, customer, input.kind);
  await applyConsent(ctx, customer, input);
};
