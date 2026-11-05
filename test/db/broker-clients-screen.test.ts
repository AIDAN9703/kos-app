import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { brokers, customers } from "@/database/schema";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { brokerNavItems } from "@/shared/lib/constants/navigation-data";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  brokerLogin,
  linkClient,
  makeBoat,
  makeBroker,
  makeClient,
  makeStaff,
  sessionOf,
  tripWindow,
  unique,
} from "./setup";

/**
 * A broker's Clients screen and Calendar (PORTALS 5.1, rule 13.3):
 * - Clients reads only their own clients, each with their trips with the
 *   broker and the next one's Paid word, and nothing else: no commission,
 *   nobody else's guest.
 * - Add client, through its action: a new client, their own client found
 *   again ("Already your client"), anyone else's email or phone refused, a
 *   bad email on its field, and nothing for a login that doesn't take clients.
 * - The Clients pill is a working broker's: never an admin's, a retired or
 *   team record's, or a login with no record.
 * - Their Calendar shows their client's trip with them by name, and KOS's
 *   older trip for that same client as Busy.
 */

const ALREADY_A_GUEST = "Already a KOS guest. Ask the team.";
const TEAM_ONLY = "Only the KOS team can do that.";
const NY = "America/New_York"; // the fixtures' boats are in Miami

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

// The action revalidates the page; there's no Next request here.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { getMyClients, showsClients } = await import("@/features/customers/clients.data");
const { addClientAction } = await import("@/features/customers/clients.actions");
const { getFleetCalendar } = await import("@/features/availability/fleet-calendar.data");
const tripDoor = await import("@/features/trips/trip.data");
const { recordManualPayment } = await import("@/features/payments/staff-payments.data");

function signIn(who: { userId: string }, roles: SessionUser["roles"] = ["broker"]): void {
  session.user = sessionOf(who.userId, roles);
}

/** A trip the staff member makes for the guest on a new boat (their broker's when the guest is a client). */
async function tripFor(
  by: StaffActor,
  customerId: string,
  days: number,
  boatId?: string
): Promise<{ tripId: string; number: number; boatId: string }> {
  const boat = boatId ?? (await makeBoat()).boatId;
  const made = await runUseCase(
    createTrip,
    {
      customer: { customerId },
      boats: [{ boatId: boat, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      send: { email: false, sms: false },
    },
    by
  );
  return { tripId: made.tripId, number: made.number, boatId: boat };
}

async function pay(tripId: string, amountCents: number): Promise<void> {
  await recordManualPayment({
    tripId,
    amountCents,
    method: "ZELLE",
    receivedAt: new Date(),
    idempotencyKey: `key-${unique("k")}`,
  });
}

describe("Clients", () => {
  it("lists only the broker's own clients, with the Trips list's Paid words and no commission", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker({ rateBps: 1500 });
    const rival = await makeBroker({ rateBps: 2000 });
    const client = await makeClient(broker.brokerId);
    const quiet = await makeClient(broker.brokerId);
    const theirs = await makeClient(rival.brokerId);
    const kos = await makeClient(null);
    const trip = await tripFor(broker.actor, client.customerId, 50);
    const rivalTrip = await tripFor(rival.actor, theirs.customerId, 51);
    const kosTrip = await tripFor(admin.actor, kos.customerId, 52);

    signIn(broker);
    const read = async (id: string) =>
      (await getMyClients()).clients.find((c) => c.customerId === id);
    const vm = await getMyClients();
    expect(vm.canAdd).toBe(true);
    expect(vm.clients.map((c) => c.customerId).sort()).toEqual(
      [client.customerId, quiet.customerId].sort()
    );
    const row = await read(client.customerId);
    expect(row).toEqual({
      customerId: client.customerId,
      name: client.name,
      email: client.email,
      phone: client.phone,
      trips: 1,
      trip: {
        tripId: trip.tripId,
        ref: formatTripRef(trip.number),
        stage: "QUOTED",
        boatName: expect.any(String),
        startsAt: expect.any(Date),
        timezone: expect.any(String),
        paid: "UNPAID",
      },
    });
    expect(await read(quiet.customerId)).toMatchObject({ trips: 0, trip: null });
    const shown = JSON.stringify(vm);
    for (const leak of [
      theirs.name,
      theirs.email,
      theirs.phone,
      kos.name,
      kos.email,
      kos.phone,
      rivalTrip.tripId,
      kosTrip.tripId,
      formatTripRef(rivalTrip.number),
      formatTripRef(kosTrip.number),
    ]) {
      expect(shown).not.toContain(leak);
    }
    expect(shown).not.toMatch(/commission|rate|bps|cents/i);

    // The team takes the deposit, then the rest: Deposit, then Paid.
    signIn(admin, ["admin"]);
    const { totalCents, depositCents } = (await tripDoor.getTripPage(trip.tripId)).money;
    await pay(trip.tripId, depositCents);
    signIn(broker);
    expect((await read(client.customerId))?.trip?.paid).toBe("DEPOSIT");
    signIn(admin, ["admin"]);
    await pay(trip.tripId, totalCents - depositCents);
    signIn(broker);
    expect((await read(client.customerId))?.trip?.paid).toBe("PAID");

    // The rival broker sees only theirs.
    signIn(rival);
    expect((await getMyClients()).clients.map((c) => c.customerId)).toEqual([theirs.customerId]);
  });

  it("is empty for an admin, who adds guests from People", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    await makeClient(broker.brokerId);
    signIn(admin, ["admin"]);
    expect(await getMyClients()).toEqual({ canAdd: false, clients: [] });
  });
});

describe("Add client, through its action", () => {
  it("adds a client, finds their own again, and refuses anyone else's email or phone", async () => {
    const broker = await makeBroker();
    const rival = await makeBroker();
    const kos = await makeClient(null);
    const theirs = await makeClient(rival.brokerId);
    const staff = await makeStaff();
    signIn(broker);
    const email = `${unique("new")}@guests.test`;

    const added = await addClientAction({ name: "Ana Ruiz", email, phone: "" });
    expect(added).toEqual({
      success: true,
      data: { customerId: expect.any(String), created: true },
      message: "Client added.",
    });
    const id = added.data!.customerId;
    const [row] = await db.select().from(customers).where(eq(customers.id, id));
    expect(row).toMatchObject({ name: "Ana Ruiz", email, phone: null, brokerId: broker.brokerId });
    expect((await getMyClients()).clients.map((c) => c.customerId)).toEqual([id]);

    // Their own client again, by email in another case: found, not added twice.
    expect(await addClientAction({ name: "Ana", email: email.toUpperCase() })).toEqual({
      success: true,
      data: { customerId: id, created: false },
      message: "Already your client.",
    });

    for (const contact of [
      { email: kos.email },
      { phone: kos.phone },
      { email: theirs.email },
      { phone: theirs.phone },
      { email: staff.email },
    ]) {
      expect(await addClientAction({ name: "Someone", ...contact })).toEqual({
        success: false,
        error: ALREADY_A_GUEST,
      });
    }
    const bad = await addClientAction({ name: "", email: "not-an-email" });
    expect(bad.success).toBe(false);
    expect(Object.keys(bad.fieldErrors ?? {}).sort()).toEqual(["email", "name"]);

    expect(
      await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.brokerId, broker.brokerId))
    ).toEqual([{ id }]);
    expect(
      (await db.select().from(customers).where(eq(customers.id, kos.customerId)))[0].brokerId
    ).toBeNull();
  });

  it("adds nothing for a login that doesn't take clients", async () => {
    const retired = await makeBroker({ isActive: false });
    const team = await makeBroker({ isTeam: true });
    const login = await brokerLogin();
    const email = `${unique("x")}@guests.test`;
    for (const who of [retired, team, login]) {
      signIn(who);
      expect(await addClientAction({ name: "Someone", email })).toEqual({
        success: false,
        error: TEAM_ONLY,
      });
    }
    const admin = await makeStaff();
    signIn(admin, ["admin"]);
    expect((await addClientAction({ name: "Someone", email })).success).toBe(false);
    expect(await db.select().from(customers).where(eq(customers.email, email))).toEqual([]);
  });
});

describe("The Clients pill", () => {
  it("shows only for a broker who takes clients, never for an admin", async () => {
    const pills = async () => brokerNavItems(await showsClients()).map((p) => p.label);
    const working = await makeBroker();
    signIn(working);
    expect(await pills()).toEqual(["Trips", "Clients", "Calendar", "Earnings"]);

    // An admin with an outside record of their own (from before C1): still an admin.
    const admin = await makeStaff();
    await inTransaction((tx) =>
      tx.insert(brokers).values({
        userId: admin.userId,
        name: "Admin's record",
        email: admin.email,
        isTeam: false,
        isActive: true,
      })
    );
    const founder = await makeStaff(["admin", "superadmin"]);
    const retired = await makeBroker({ isActive: false });
    const team = await makeBroker({ isTeam: true });
    const login = await brokerLogin();
    for (const [who, roles] of [
      [admin, ["admin"]],
      [admin, ["admin", "broker"]],
      [founder, ["admin", "superadmin"]],
      [retired, ["broker"]],
      [team, ["broker"]],
      [login, ["broker"]],
    ] as const) {
      signIn(who, [...roles]);
      expect(await showsClients()).toBe(false);
      expect(await pills()).toEqual(["Trips", "Calendar", "Earnings"]);
    }
  });
});

describe("A client's trips on the broker's Calendar", () => {
  it("shows the trip with the broker by name, and KOS's older trip for that client as Busy", async () => {
    const admin = await makeStaff();
    const broker = await makeBroker();
    const boat = await makeBoat();
    const guest = await makeClient(null);
    // KOS's trip, from before the guest was the broker's client: it stays KOS's.
    const older = await tripFor(admin.actor, guest.customerId, 60, boat.boatId);
    await linkClient(guest.customerId, broker.brokerId);
    const theirs = await tripFor(admin.actor, guest.customerId, 61, boat.boatId);

    signIn(broker);
    const vm = await getFleetCalendar({
      from: localDate(tripWindow(60).startsAt, NY),
      range: "14",
      boatIds: [boat.boatId],
    });
    const items = vm.rows[0]?.items ?? [];
    expect(items.filter((i) => i.tripId === theirs.tripId)).not.toHaveLength(0);
    expect(items.find((i) => i.tripId === theirs.tripId)?.guestName).toBe(guest.name);
    expect(items.some((i) => i.tripId === older.tripId)).toBe(false);
    expect(items.filter((i) => i.kind === "busy")).toHaveLength(1);
    expect(JSON.stringify(vm)).not.toContain(formatTripRef(older.number));
  });
});
