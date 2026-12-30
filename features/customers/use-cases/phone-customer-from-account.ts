import { logEvent } from "@/features/history/log";
import { normalizePhone } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import type { CustomerRow } from "../customer.types";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";

/**
 * GUEST. A guest who books gave a phone number (the booking page asks for
 * one): their customer record, the one the team, the crew and the trip's
 * texts read, takes it while it has none. The customer's own login fills a
 * blank and never overwrites (rule 2.1): a number the team typed, or one the
 * guest gave before, stays. Returns the customer as it now is.
 *
 * The number is the account's, proven or not: it is what they said to call,
 * as a number typed on a public form is. Text sign-in still needs a proven one.
 */
export const phoneCustomerFromAccount: UseCase<
  { userId: string; customer: CustomerRow },
  CustomerRow
> = async (ctx, input) => {
  if (ctx.actor.kind === "GUEST" && ctx.actor.userId !== input.userId) {
    throw new AccessDenied(undefined, 403);
  }
  const { customer } = input;
  if (customer.phone !== null || customer.userId !== input.userId) return customer;
  const phone = normalizePhone(
    (await customerReads.getUserContact(ctx.tx, input.userId))?.phoneNumber
  );
  if (!phone) return customer;

  await customerWrites.updateCustomer(ctx.tx, customer.id, { phone });
  await logEvent(ctx, {
    customerId: customer.id,
    subjectUserId: input.userId,
    type: EVENT_TYPES.CUSTOMER_UPDATED,
    summary: "Phone taken from the guest's account",
    before: { phone: null },
    after: { phone },
  });
  return { ...customer, phone };
};
