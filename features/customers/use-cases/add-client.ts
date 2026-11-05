import { requireActorCan } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { addsClients, brokerOf } from "./broker-clients";
import { findOrCreateCustomer } from "./find-or-create-customer";

/**
 * A broker's Add client (rule 13.3): a guest of their own, linked to their
 * broker record, with no trip or lead yet. Only a broker whose outside
 * record is active adds clients (addsClients). findOrCreateCustomer does the rest: an
 * email or phone that is anyone else's is refused (ALREADY_A_GUEST) before
 * anything is made, their own client with it is found and filled in, and a
 * new one is linked to them and logged.
 */
export const addClient: UseCase<
  { name: string; email: string | null; phone: string | null },
  { customerId: string; created: boolean }
> = async (ctx, input) => {
  requireActorCan(ctx.actor, { customer: ["edit"] });
  if (!brokerOf(ctx.actor)) throw new AccessDenied();
  if (!(await addsClients(ctx.tx, ctx.actor)))
    throw new AccessDenied("Only the KOS team can do that.");
  const { customerId, created } = await findOrCreateCustomer(ctx, { ...input, source: "staff" });
  return { customerId, created };
};
