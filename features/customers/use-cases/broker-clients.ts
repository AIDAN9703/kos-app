import type { Queryable } from "@/database/client";
import { actorCan, type Actor } from "@/shared/lib/auth/actor";
import { clientIdsOf } from "../queries/customers.reads";

/**
 * A broker reaches only their own clients (customers on trips or leads
 * assigned to them, or on trips they brought): searching, picking, matching
 * by email or phone, editing. The broker's user id for staff who can't see
 * every customer (customer:view-all); null for everyone else.
 */
export function brokerOf(actor: Actor): string | null {
  return actor.kind === "STAFF" && !actorCan(actor, { customer: ["view-all"] })
    ? actor.userId
    : null;
}

/** May this actor pick the customer by id? Admins and the system any; a broker their own clients. */
export async function reachesCustomer(
  q: Queryable,
  actor: Actor,
  customerId: string
): Promise<boolean> {
  const broker = brokerOf(actor);
  return broker === null || (await clientIdsOf(q, broker, [customerId])).has(customerId);
}
