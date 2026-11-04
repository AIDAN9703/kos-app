import "server-only";

import { z } from "zod";
import { db } from "@/database/client";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import type { CustomerOption } from "./customer.types";
import { searchCustomers } from "./queries/customers.reads";
import { updateCustomerDetails } from "./use-cases";
import { brokerOf } from "./use-cases/broker-clients";

/**
 * Customers (rule 2.1): everyone KOS deals with, account or not. Editing
 * their details (a row of their person page, features/people) and the trip
 * composer's picker. Staff (customer:view, customer:edit); a broker reaches
 * only their own clients (broker-clients.ts). The People list and the person
 * page read through features/people/people.data.ts.
 */

const id = z.string().uuid("That customer id isn't valid.");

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
});

export async function updateCustomer(raw: unknown): Promise<void> {
  const user = await assertCan({ customer: ["edit"] });
  const input = parseOrThrow(updateSchema, raw);
  await runUseCase(updateCustomerDetails, input, staffActor(user));
}

/** The trip composer's customer picker: a broker finds only their own clients. */
export async function searchCustomersForComposer(text: string): Promise<CustomerOption[]> {
  const user = await assertCan({ customer: ["view"] });
  const query = parseOrThrow(z.string().trim().max(200), text);
  return query ? searchCustomers(db, query, brokerOf(staffActor(user))) : [];
}
