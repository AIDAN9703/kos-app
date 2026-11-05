import type { Queryable } from "@/database/client";
import { actorCan, type Actor } from "@/shared/lib/auth/actor";
import { AccessDenied } from "@/shared/lib/errors";
import { ALREADY_A_GUEST } from "../domain/guest-box";
import {
  clientIdsOf,
  findCustomerByEmail,
  findCustomersByPhone,
  findLoginsByContact,
  getOwnBrokerRecord,
} from "../queries/customers.reads";

/**
 * A broker reaches only their own clients (customers linked to their broker
 * record): searching, picking, matching by email or phone, editing. The
 * broker's user id for staff who can't see every customer
 * (customer:view-all); null for everyone else.
 */
export function brokerOf(actor: Actor): string | null {
  return actor.kind === "STAFF" && !actorCan(actor, { customer: ["view-all"] })
    ? actor.userId
    : null;
}

/**
 * Add client's rule (addClient, and the Clients pill): a broker, not an
 * admin (brokerOf), who may edit customers and whose outside broker record
 * is active. A retired broker keeps their clients but adds none.
 */
export async function addsClients(q: Queryable, actor: Actor): Promise<boolean> {
  const broker = brokerOf(actor);
  if (broker === null || !actorCan(actor, { customer: ["edit"] })) return false;
  return (await getOwnBrokerRecord(q, broker))?.isActive === true;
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

/**
 * A broker's guest box, Add client and client edits reach only their own
 * clients: an email or a phone that is any other customer's, or any login's
 * whose customer isn't already their client (one not linked to a customer
 * yet, their own included), is refused before anything is made, filled in
 * or shown (ALREADY_A_GUEST), and the team takes it. `except`: the client
 * being edited.
 */
export async function refuseOthersGuests(
  q: Queryable,
  brokerUserId: string,
  c: { email: string | null; digits: string | null },
  except?: string
): Promise<void> {
  const byEmail = c.email ? await findCustomerByEmail(q, c.email) : null;
  const byPhone = c.digits ? await findCustomersByPhone(q, c.digits) : [];
  const logins = await findLoginsByContact(q, c);
  if (logins.some((l) => l.customerId === null)) throw new AccessDenied(ALREADY_A_GUEST);
  const matches = [
    ...(byEmail ? [byEmail.id] : []),
    ...byPhone.map((m) => m.id),
    ...logins.map((l) => l.customerId as string),
  ].filter((id) => id !== except);
  const theirs = await clientIdsOf(q, brokerUserId, matches);
  if (matches.some((id) => !theirs.has(id))) throw new AccessDenied(ALREADY_A_GUEST);
}
