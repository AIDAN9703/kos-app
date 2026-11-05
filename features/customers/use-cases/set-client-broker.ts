import { getBrokerNames } from "@/features/commissions/queries/commissions.reads";
import { logEvent } from "@/features/history/log";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { requireActorCan } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import type { UseCase } from "@/shared/lib/use-case";
import { getWorkingBroker } from "../queries/customers.reads";
import { lockCustomer, updateCustomer } from "../queries/customers.writes";

const NOT_A_BROKER = "Pick an active outside broker who signs in.";

/**
 * A super admin moves a client to another broker, or unlinks them (null:
 * KOS's guest), rule 13.3. It decides who earns on their next trips, so it
 * needs commission:manage. The broker takes clients now (an outside record,
 * active, whose login is active) and isn't the guest's own login. Only new
 * trips and leads follow: the guest's trips and leads stay where they are.
 * Logged on the guest as customer.broker_set, before and after.
 */
export const setClientBroker: UseCase<
  { customerId: string; brokerId: string | null },
  { changed: boolean }
> = async (ctx, input) => {
  requireActorCan(
    ctx.actor,
    { commission: ["manage"] },
    "Only a super admin can move a client to another broker."
  );
  const customer = await lockCustomer(ctx.tx, input.customerId);
  if (customer.brokerId === input.brokerId) return { changed: false };
  if (input.brokerId !== null) {
    const to = await getWorkingBroker(ctx.tx, input.brokerId);
    if (!to) throw new InvalidFields({ brokerId: [NOT_A_BROKER] }, NOT_A_BROKER);
    if (to.userId === customer.userId) {
      throw new InvalidFields(
        { brokerId: ["A broker can't be their own client."] },
        "A broker can't be their own client."
      );
    }
  }

  await updateCustomer(ctx.tx, customer.id, { brokerId: input.brokerId, updatedAt: ctx.now });
  const names = await getBrokerNames(
    ctx.tx,
    [customer.brokerId, input.brokerId].filter((id): id is string => id !== null)
  );
  const from = customer.brokerId ? (names.get(customer.brokerId) ?? "their broker") : null;
  const to = input.brokerId ? (names.get(input.brokerId) ?? "a broker") : null;
  await logEvent(ctx, {
    customerId: customer.id,
    type: EVENT_TYPES.CUSTOMER_BROKER_SET,
    summary: to
      ? `Client of ${to}${from ? `, moved from ${from}` : ""}`
      : `KOS's guest, no longer ${from}'s client`,
    before: { brokerId: customer.brokerId },
    after: { brokerId: input.brokerId },
  });
  return { changed: true };
};
