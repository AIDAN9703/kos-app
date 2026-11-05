import { describe, expect, it, vi } from "vitest";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/database/client";
import { customers, events, inquiries, users } from "@/database/schema";
import { linkCustomerToUser } from "@/features/customers/use-cases";
import { submitInquiry } from "@/features/inquiries/use-cases";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { systemActor, type StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  brokerLogin,
  linkClient,
  makeBoat,
  makeBroker,
  makeClient,
  makeGuest,
  makeStaff,
  newPhone,
  sessionOf,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * A broker's clients (BUSINESS-RULES 13.3): the guests linked to their broker
 * record, for good.
 * - Add client makes a guest of their own; an email or phone that's anyone
 *   else's, a login's included, is refused, and a broker who can't take
 *   clients adds none. Changing a client's email or phone is refused the same.
 * - A broker is never their own client.
 * - Clients lists theirs with how to reach them, their trips with the
 *   broker, and the next or latest one with whether the guest has paid.
 * - Only a super admin moves a client to another broker or unlinks them;
 *   the client's trips stay where they are, and only new ones follow.
 * - A broker login with no broker record has no clients and sees nothing.
 */

const ALREADY_A_GUEST = "Already a KOS guest. Ask the team.";
const TEAM_ONLY = "Only the KOS team can do that.";

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (request: Parameters<typeof rolesCan>[1]) => {
      if (!session.user) throw new AccessDenied("Not signed in", 401);
      if (!rolesCan(session.user.roles, request)) throw new AccessDenied();
      return session.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, request),
  };
});

const { addClient, getMyClients } = await import("@/features/customers/clients.data");
const { searchCustomersForComposer, setClientBroker, updateCustomer } = await import(
  "@/features/customers/customers.data"
);
const { getPipeline } = await import("@/features/pipeline/pipeline.data");
const tripDoor = await import("@/features/trips/trip.data");
const { recordManualPayment } = await import("@/features/payments/staff-payments.data");

function signIn(who: { userId: string }, roles: SessionUser["roles"] = ["broker"]): void {
  session.user = sessionOf(who.userId, roles);
}

async function customerRow(id: string) {
  const [row] = await db.select().from(customers).where(eq(customers.id, id));
  return row;
}

async function brokerSetEvents(customerId: string) {
  return db
    .select()
    .from(events)
    .where(and(eq(events.customerId, customerId), eq(events.type, EVENT_TYPES.CUSTOMER_BROKER_SET)))
    .orderBy(asc(events.createdAt));
}

/** A trip the staff member makes for the guest (their broker's when the guest is a client). */
async function tripFor(by: StaffActor, customerId: string, days: number): Promise<string> {
  const boat = await makeBoat();
  const made = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId: boat.boatId, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      send: { email: false, sms: false },
    },
    by
  );
  return made.tripId;
}

describe("Add client", () => {
  it("makes a guest of the broker's own, and refuses anyone else's email or phone", async () => {
    const broker = await makeBroker();
    signIn(broker);
    const email = `${unique("new")}@guests.test`;
    const phone = newPhone();

    const added = await addClient({ name: "Maria Lopez", email, phone });
    expect(added.created).toBe(true);
    expect(await customerRow(added.customerId)).toMatchObject({
      name: "Maria Lopez",
      email,
      phone,
      brokerId: broker.brokerId,
      userId: null,
    });
    expect(await brokerSetEvents(added.customerId)).toEqual([
      expect.objectContaining({
        summary: `Client of ${broker.name}`,
        before: { brokerId: null },
        after: { brokerId: broker.brokerId },
        actorUserId: broker.userId,
      }),
    ]);
    // Their own client again: found, not made twice.
    expect(await addClient({ name: "Maria L.", email })).toEqual({
      customerId: added.customerId,
      created: false,
    });

    // KOS's guest, and another broker's client: refused, and nothing changes.
    const kos = await makeClient(null);
    const other = await makeBroker();
    const theirs = await makeClient(other.brokerId);
    for (const contact of [
      { email: kos.email },
      { phone: kos.phone },
      { email: theirs.email },
      { phone: theirs.phone },
    ]) {
      await expect(addClient({ name: "Someone", ...contact })).rejects.toThrow(ALREADY_A_GUEST);
    }
    expect((await customerRow(kos.customerId)).brokerId).toBeNull();
    expect((await customerRow(theirs.customerId)).brokerId).toBe(other.brokerId);
    expect(
      await db.select().from(customers).where(eq(customers.brokerId, broker.brokerId))
    ).toHaveLength(1);
  });

  it("refuses a login's email or phone, unless that login's guest is already theirs", async () => {
    const broker = await makeBroker();
    // A team member who has never had a guest record, with a phone on their login.
    const staff = await makeStaff();
    const staffPhone = newPhone();
    await inTransaction((tx) =>
      tx.update(users).set({ phoneNumber: staffPhone }).where(eq(users.id, staff.userId))
    );
    signIn(broker);
    for (const contact of [
      { email: staff.email },
      { email: staff.email.toUpperCase() },
      { phone: staffPhone },
      { email: broker.email },
    ]) {
      await expect(addClient({ name: "Someone", ...contact })).rejects.toThrow(ALREADY_A_GUEST);
    }
    expect(
      await db.select().from(customers).where(eq(customers.brokerId, broker.brokerId))
    ).toEqual([]);

    // Their client who has since made an account is still theirs to find.
    const guest = await makeGuest();
    const client = await makeClient(broker.brokerId, { userId: guest.userId, email: guest.email });
    expect(await addClient({ name: "Client", email: guest.email })).toEqual({
      customerId: client.customerId,
      created: false,
    });
  });

  it("is only for a broker who takes clients", async () => {
    const retired = await makeBroker({ isActive: false });
    const team = await makeBroker({ isTeam: true });
    const login = await brokerLogin();
    for (const who of [retired, team, login]) {
      signIn(who);
      await expect(
        addClient({ name: "Someone", email: `${unique("x")}@guests.test` })
      ).rejects.toThrow(TEAM_ONLY);
    }
    // The team adds guests from People.
    const admin = await makeStaff();
    signIn(admin, ["admin"]);
    await expect(addClient({ name: "Someone" })).rejects.toBeInstanceOf(AccessDenied);
    expect(await db.select().from(customers).where(eq(customers.name, "Someone"))).toEqual([]);
  });
});

describe("Clients", () => {
  it("lists the broker's clients with their trips with the broker and whether they've paid", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    const other = await makeBroker();
    const busy = await makeClient(broker.brokerId);
    const quiet = await makeClient(broker.brokerId);
    const theirs = await makeClient(other.brokerId);
    await tripFor(other.actor, theirs.customerId, 30);

    // An older trip of KOS's, from before the guest was theirs, stays KOS's.
    const kos = await makeClient(null);
    const before = await tripFor(admin.actor, kos.customerId, 31);
    await linkClient(kos.customerId, broker.brokerId);

    await tripFor(broker.actor, busy.customerId, 60);
    const next = await tripFor(broker.actor, busy.customerId, 32);
    signIn(broker);
    const vm = await getMyClients();
    expect(vm.canAdd).toBe(true);
    expect(vm.clients.map((c) => c.customerId).sort()).toEqual(
      [busy.customerId, quiet.customerId, kos.customerId].sort()
    );
    const row = (id: string) => vm.clients.find((c) => c.customerId === id);
    expect(row(busy.customerId)).toMatchObject({
      name: busy.name,
      email: busy.email,
      phone: busy.phone,
      trips: 2,
      trip: { tripId: next, stage: "QUOTED", paid: "UNPAID" },
    });
    expect(row(quiet.customerId)).toMatchObject({ trips: 0, trip: null });
    expect(row(kos.customerId)).toMatchObject({ trips: 0, trip: null });
    expect(JSON.stringify(vm)).not.toContain(theirs.name);
    expect(JSON.stringify(vm)).not.toContain(before);

    // The team takes the deposit: the next trip reads Deposit.
    signIn(admin, ["admin"]);
    const { depositCents } = (await tripDoor.getTripPage(next)).money;
    await recordManualPayment({
      tripId: next,
      amountCents: depositCents,
      method: "ZELLE",
      receivedAt: new Date(),
      idempotencyKey: `key-${unique("k")}`,
    });
    signIn(broker);
    const paid = (await getMyClients()).clients.find((c) => c.customerId === busy.customerId);
    expect(paid?.trip).toMatchObject({ tripId: next, paid: "DEPOSIT" });
  });

  it("is empty, and nothing else shows, for a broker login with no broker record", async () => {
    const admin = await makeStaff();
    const kos = await makeClient(null);
    await tripFor(admin.actor, kos.customerId, 34);
    const login = await brokerLogin();
    signIn(login);

    expect(await getMyClients()).toEqual({ canAdd: false, clients: [] });
    expect((await getPipeline({ search: kos.name }, "broker")).rows).toEqual([]);
    expect(await searchCustomersForComposer(kos.name)).toEqual([]);
    const boat = await makeBoat();
    await expect(
      tripDoor.createTrip({
        customer: { name: "New Guest", email: `${unique("new")}@guests.test`, source: "staff" },
        boats: [{ boatId: boat.boatId, ...tripWindow(35), guestCount: 6 }],
        channel: "PHONE",
      })
    ).rejects.toThrow(TEAM_ONLY);
  });
});

describe("A client's details", () => {
  it("refuse an email or phone that's another guest's or a login's", async () => {
    const broker = await makeBroker();
    const client = await makeClient(broker.brokerId);
    const sibling = await makeClient(broker.brokerId);
    const kos = await makeClient(null);
    const staff = await makeStaff();
    signIn(broker);
    for (const patch of [{ phone: kos.phone }, { email: kos.email }, { email: staff.email }]) {
      await expect(updateCustomer({ customerId: client.customerId, patch })).rejects.toThrow(
        ALREADY_A_GUEST
      );
    }
    expect(await customerRow(client.customerId)).toMatchObject({
      email: client.email,
      phone: client.phone,
    });
    // Their own other client's phone is theirs to give (one family, one phone).
    await updateCustomer({ customerId: client.customerId, patch: { phone: sibling.phone } });
    expect((await customerRow(client.customerId)).phone).toBe(sibling.phone);
  });

  it("never make a broker their own client: their own guest record goes back to KOS", async () => {
    const broker = await makeBroker();
    // A client record with the broker's own email, from before a broker could be refused it.
    const own = await makeClient(broker.brokerId, { email: broker.email });
    expect(
      await runUseCase(linkCustomerToUser, { userId: broker.userId }, systemActor("sign-in"))
    ).toEqual({ customerId: own.customerId, linked: true });
    expect(await customerRow(own.customerId)).toMatchObject({
      userId: broker.userId,
      brokerId: null,
    });
    expect(
      (await brokerSetEvents(own.customerId)).map((e) => [e.summary, e.before, e.after])
    ).toEqual([
      [
        `KOS's guest, no longer ${broker.name}'s client: a broker can't be their own client`,
        { brokerId: broker.brokerId },
        { brokerId: null },
      ],
    ]);
  });
});

describe("Moving a client", () => {
  it("is a super admin's: their trips stay, and only new ones follow", async () => {
    const admin = await makeStaff();
    const founder = await makeStaff(["admin", "superadmin"]);
    const from = await makeBroker();
    const to = await makeBroker();
    const client = await makeClient(from.brokerId);
    const old = await tripFor(admin.actor, client.customerId, 36);
    expect((await tripRow(old))?.staffUserId).toBe(from.userId);

    for (const who of [from, to]) {
      signIn(who);
      await expect(
        setClientBroker({ customerId: client.customerId, brokerId: to.brokerId })
      ).rejects.toBeInstanceOf(AccessDenied);
    }
    signIn(admin, ["admin"]);
    await expect(
      setClientBroker({ customerId: client.customerId, brokerId: to.brokerId })
    ).rejects.toBeInstanceOf(AccessDenied);
    expect((await customerRow(client.customerId)).brokerId).toBe(from.brokerId);

    signIn(founder, ["admin", "superadmin"]);
    expect(await setClientBroker({ customerId: client.customerId, brokerId: to.brokerId })).toEqual(
      { changed: true }
    );
    expect(await setClientBroker({ customerId: client.customerId, brokerId: to.brokerId })).toEqual(
      { changed: false }
    );
    expect((await customerRow(client.customerId)).brokerId).toBe(to.brokerId);
    expect((await tripRow(old))?.staffUserId).toBe(from.userId);
    expect((await tripRow(await tripFor(admin.actor, client.customerId, 37)))?.staffUserId).toBe(
      to.userId
    );

    // Unlinked: KOS's guest, and their next lead is nobody's yet.
    await setClientBroker({ customerId: client.customerId, brokerId: null });
    expect((await customerRow(client.customerId)).brokerId).toBeNull();
    const lead = await runUseCase(
      submitInquiry,
      {
        contact: { name: client.name, email: client.email, source: "inquiry" },
        channel: "WEBSITE",
        websiteForm: "CONTACT",
      },
      systemActor("public form")
    );
    expect(
      (await db.select().from(inquiries).where(eq(inquiries.id, lead.inquiryId)))[0].staffUserId
    ).toBeNull();
    expect((await tripRow(old))?.staffUserId).toBe(from.userId);

    const history = (await brokerSetEvents(client.customerId)).map((e) => [
      e.summary,
      e.before,
      e.after,
    ]);
    expect(history).toEqual([
      [
        `Client of ${to.name}, moved from ${from.name}`,
        { brokerId: from.brokerId },
        { brokerId: to.brokerId },
      ],
      [`KOS's guest, no longer ${to.name}'s client`, { brokerId: to.brokerId }, { brokerId: null }],
    ]);
  });

  it("goes only to a broker who takes clients, and never to the guest's own login", async () => {
    const founder = await makeStaff(["admin", "superadmin"]);
    const retired = await makeBroker({ isActive: false });
    const team = await makeBroker({ isTeam: true });
    const broker = await makeBroker();
    const client = await makeClient(null);
    signIn(founder, ["admin", "superadmin"]);
    for (const brokerId of [retired.brokerId, team.brokerId]) {
      await expect(setClientBroker({ customerId: client.customerId, brokerId })).rejects.toThrow(
        "Pick an active outside broker who signs in."
      );
    }
    // The broker's own guest record (they booked a trip as a guest once).
    const own = await makeClient(null, { userId: broker.userId });
    await expect(
      setClientBroker({ customerId: own.customerId, brokerId: broker.brokerId })
    ).rejects.toThrow("A broker can't be their own client.");
    expect(await brokerSetEvents(client.customerId)).toEqual([]);
  });
});
