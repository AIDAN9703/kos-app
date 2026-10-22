import { logEvent } from "@/features/history/log";
import { normalizeEmail } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { UseCase } from "@/shared/lib/use-case";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";
import { hasMarketingConsent } from "./record-consent";

/**
 * A Resend unsubscribe (rule 14.2): the customer with that email stops getting
 * marketing from `at`. An older unsubscribe, or one that came after a newer
 * consent was already recorded, changes nothing. An unknown email is ignored.
 */
export const recordMarketingUnsubscribe: UseCase<{ email: string; at: Date }, void> = async (
  ctx,
  input
) => {
  const email = normalizeEmail(input.email);
  if (!email) return;
  const found = await customerReads.findCustomerByEmail(ctx.tx, email);
  if (!found) return;
  const customer = await customerWrites.lockCustomer(ctx.tx, found.id);
  const alreadyOut = customer.marketingUnsubscribedAt !== null && !hasMarketingConsent(customer);
  const consentIsNewer =
    customer.marketingConsentAt !== null && customer.marketingConsentAt > input.at;
  if (alreadyOut || consentIsNewer) return;

  await customerWrites.updateCustomer(ctx.tx, customer.id, {
    marketingUnsubscribedAt: input.at,
    updatedAt: ctx.now,
  });
  await logEvent(ctx, {
    customerId: customer.id,
    type: EVENT_TYPES.CONSENT_CHANGED,
    summary: "Marketing email: unsubscribed",
    channel: "resend",
    before: { marketingUnsubscribedAt: customer.marketingUnsubscribedAt },
    after: { marketingUnsubscribedAt: input.at },
    data: { kind: "MARKETING_EMAIL", given: false, source: "resend" },
  });
};
