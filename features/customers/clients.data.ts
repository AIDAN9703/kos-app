import "server-only";

import { db } from "@/database/client";
import { newGuestSchema } from "@/features/people/people.validation";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import type { ClientsVM } from "./customer.types";
import { clientRows, listClients } from "./queries/clients.reads";
import { addClient as addClientUseCase } from "./use-cases";
import { addsClients } from "./use-cases/broker-clients";

/**
 * A broker's Clients (/brokers/clients, rule 13.3): the guests linked to
 * their broker record, how to reach them, how many trips they have with the
 * broker, and the next one (or else the latest) with whether the guest has
 * paid, in the Trips list's words (clientRows; the team reads the same rows
 * on the broker's person page). Never commission. Add client makes a
 * guest of their own. customer:view to read, customer:edit to add; a login
 * with no broker record has no clients. Only a broker who adds clients gets
 * the Clients pill (showsClients); a retired one still sees theirs here.
 */

/** The broker portal's Clients pill: only for a broker who adds clients (admins never do). */
export async function showsClients(): Promise<boolean> {
  return addsClients(db, staffActor(await assertCan({ customer: ["view"] })));
}

/** The broker's clients, by name, and whether they may add one. */
export async function getMyClients(): Promise<ClientsVM> {
  const me = await assertCan({ customer: ["view"] });
  const rows = await clientRows(db, me.id, await listClients(db, me.id), new Date());
  return { canAdd: await addsClients(db, staffActor(me)), clients: rows };
}

/** Add client: a guest of the broker's own (addClient); an email or phone that's anyone else's is refused. */
export async function addClient(raw: unknown): Promise<{ customerId: string; created: boolean }> {
  const me = await assertCan({ customer: ["edit"] });
  const input = parseOrThrow(newGuestSchema, raw);
  return runUseCase(
    addClientUseCase,
    { name: input.name, email: input.email || null, phone: input.phone || null },
    staffActor(me)
  );
}
