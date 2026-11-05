import "server-only";

import { db } from "@/database/client";
import { newGuestSchema } from "@/features/people/people.validation";
import { tripPaidState } from "@/features/pipeline/domain/row-words";
import { loadTripMoneyFacts } from "@/features/trips/queries/trip-money.reads";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { staffActor } from "@/shared/lib/auth/actor";
import { parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan } from "@/shared/lib/utils/auth-utils";
import { tripMoney } from "@/shared/money";
import type { ClientRow, ClientsVM } from "./customer.types";
import { nextOrLatestTrip } from "./domain/clients";
import { listClients, listClientTrips } from "./queries/clients.reads";
import { addClient as addClientUseCase } from "./use-cases";
import { addsClients } from "./use-cases/broker-clients";

/**
 * A broker's Clients (/brokers/clients, rule 13.3): the guests linked to
 * their broker record, how to reach them, how many trips they have with the
 * broker, and the next one (or else the latest) with whether the guest has
 * paid, in the Trips list's words. Never commission. Add client makes a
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
  const now = new Date();
  const clients = await listClients(db, me.id);
  const trips = await listClientTrips(
    db,
    me.id,
    clients.map((c) => c.id)
  );
  const shown = clients.map((c) => {
    const theirs = trips.filter((t) => t.customerId === c.id);
    return { client: c, count: theirs.length, trip: nextOrLatestTrip(theirs, now) };
  });
  const facts = await loadTripMoneyFacts(
    db,
    shown.flatMap((s) => (s.trip ? [s.trip.tripId] : []))
  );
  const rows: ClientRow[] = shown.map(({ client, count, trip }) => {
    const f = trip ? facts.get(trip.tripId) : undefined;
    return {
      customerId: client.id,
      name: client.name,
      email: client.email,
      phone: client.phone,
      trips: count,
      trip: trip && {
        tripId: trip.tripId,
        ref: formatTripRef(trip.number),
        stage: trip.stage,
        boatName: trip.boatName,
        startsAt: trip.startsAt,
        timezone: trip.timezone,
        paid: f ? tripPaidState(trip.stage, tripMoney(f, localDate(now, trip.timezone))) : null,
      },
    };
  });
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
