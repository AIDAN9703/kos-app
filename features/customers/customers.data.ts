import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { alertAccessChange } from "@/features/messaging/access-alerts";
import { assertMayDeleteLogin } from "@/features/users/user.data";
import { staffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, can } from "@/shared/lib/utils/auth-utils";
import type { CustomerOption } from "./customer.types";
import { getCustomer, searchCustomers } from "./queries/customers.reads";
import {
  deleteGuest as deleteGuestUseCase,
  setClientBroker as setClientBrokerUseCase,
  updateCustomerDetails,
} from "./use-cases";
import { brokerOf } from "./use-cases/broker-clients";

/**
 * Customers (rule 2.1): everyone KOS deals with, account or not. Editing
 * their details (a row of their person page, features/people) and the trip
 * composer's picker. Staff (customer:view, customer:edit); a broker reaches
 * only their own clients (broker-clients.ts). Moving a client to another
 * broker or unlinking them decides who earns: commission:manage (super
 * admins). Deleting a guest record with no history (with its login, when
 * it has one) is the team's. The Directory list and the person page read
 * through features/people/people.data.ts.
 */

const id = z.string().guid("That customer id isn't valid.");

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

/** A field left out stays as it is; a blank one is cleared (the use case checks name and email). */
const updateSchema = z.object({
  customerId: id,
  patch: z
    .object({
      name: z.string().trim().min(1, "A customer needs a name.").max(200).optional(),
      email: optional(320).refine(
        (v) => v == null || z.string().email().safeParse(v).success,
        "That email isn't valid."
      ),
      phone: optional(40),
      company: optional(200),
      socialHandle: optional(100),
      notes: optional(5000),
    })
    .strict(),
  /** Staff's yes to SamePersonQuestion: the mailing list's record that is this guest. */
  samePersonAs: id.optional(),
});

export async function updateCustomer(raw: unknown): Promise<void> {
  const user = await assertCan({ customer: ["edit"] });
  const input = parseOrThrow(updateSchema, raw);
  await runUseCase(updateCustomerDetails, input, staffActor(user));
}

const clientBrokerSchema = z.object({
  customerId: id,
  brokerId: z.string().guid("Pick a broker.").nullable(),
});

/**
 * The person page's broker row: Move to another broker, or Unlink (null:
 * KOS's guest). The team's door (a broker is told so); the use case lets
 * only a super admin through, in its own words.
 */
export async function setClientBroker(raw: unknown): Promise<{ changed: boolean }> {
  const me = await assertCan({ customer: ["edit"] });
  if (!can(me, { customer: ["view-all"] }))
    throw new AccessDenied("Only the KOS team can do that.");
  const input = parseOrThrow(clientBrokerSchema, raw);
  return runUseCase(setClientBrokerUseCase, input, staffActor(me));
}

/**
 * The person page's ⋯ Delete on a guest record: an admin's (customer:delete;
 * a broker is told it's the team's), only a record with nothing on it
 * (deleteGuest says why not). A record with a login is deleted with its
 * login, by the login's rules too (a staff or broker login is a super
 * admin's, never your own), in the same transaction. A staff or broker
 * login deleted this way emails every super admin, as Delete on the login
 * does (alertAccessChange skips a guest's, captain's or crew login).
 */
export async function deleteGuest(raw: unknown): Promise<void> {
  const me = await assertCan({ customer: ["edit"] });
  if (!can(me, { customer: ["view-all"] }))
    throw new AccessDenied("Only the KOS team can do that.");
  if (!can(me, { customer: ["delete"] }))
    throw new AccessDenied("Only an admin can delete a guest.");
  const { customerId } = parseOrThrow(z.object({ customerId: id }), raw);
  const customer = await getCustomer(db, customerId);
  if (!customer) throw new AccessDenied("That person doesn't exist.", 404);
  const login = customer.userId ? await assertMayDeleteLogin(me, customer.userId) : null;
  await runUseCase(deleteGuestUseCase, { customerId, userId: customer.userId }, staffActor(me));
  if (login && customer.userId) {
    await alertAccessChange({
      kind: "deleted",
      person: { id: customer.userId, name: login.name, email: login.email },
      by: { name: me.name, email: me.email },
      before: login.roles,
      after: [],
      at: new Date(),
    });
  }
}

/**
 * The trip composer's customer picker: a broker finds only their own
 * clients; the team's results name each guest's broker (searchCustomers).
 */
export async function searchCustomersForComposer(text: string): Promise<CustomerOption[]> {
  const user = await assertCan({ customer: ["view"] });
  const query = parseOrThrow(z.string().trim().max(200), text);
  return query ? searchCustomers(db, query, brokerOf(staffActor(user))) : [];
}
