import { logEvent } from "@/features/history/log";
import { isStandInName } from "@/shared/domain/contact";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import * as customerReads from "../queries/customers.reads";
import * as customerWrites from "../queries/customers.writes";

/**
 * GUEST. A guest has said who they are (their account's name): their
 * customer record takes that name while its own is still a stand-in, the
 * start of their email it was given when the account was made by an emailed
 * code. A name the team typed is left alone. Returns whether it changed.
 */
export const nameCustomerFromAccount: UseCase<
  { userId: string; name: string; email: string },
  boolean
> = async (ctx, input) => {
  if (ctx.actor.kind === "GUEST" && ctx.actor.userId !== input.userId) {
    throw new AccessDenied(undefined, 403);
  }
  const name = input.name.trim();
  if (isStandInName(name, input.email)) return false;
  const customer = await customerReads.findCustomerByUser(ctx.tx, input.userId);
  if (!customer || !isStandInName(customer.name, input.email)) return false;

  await customerWrites.updateCustomer(ctx.tx, customer.id, { name });
  await logEvent(ctx, {
    customerId: customer.id,
    subjectUserId: input.userId,
    type: EVENT_TYPES.CUSTOMER_UPDATED,
    summary: "Name taken from the guest's account",
    before: { name: customer.name },
    after: { name },
  });
  return true;
};
