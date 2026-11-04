import { describe, expect, it, vi } from "vitest";
import { brokers, users } from "@/database/schema";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeOwner, makeStaff, tripWindow, unique } from "./setup";

/**
 * The trip page as a broker gets it (PORTALS 5.1, 8.3, section 9): no
 * brokers to pick for Brought by and no other broker's rate, and "the owner"
 * in place of the owner's name, team broker or not, so they can't go around
 * KOS. Their own rate shows on a trip they brought.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => {
      if (!session.user) throw new Error("Not signed in");
      return session.user;
    },
    can: (user: SessionUser, request: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, request),
  };
});

const { getTripPage } = await import("@/features/trips/trip.data");

function brokerSession(id: string): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: "Outside Broker",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles: ["broker"],
    isAdmin: false,
    isSuperAdmin: false,
    isBroker: true,
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

/** A broker login and its broker record, with a rate. */
async function makeBroker(rateBps: number, isTeam = false): Promise<{ userId: string; brokerId: string }> {
  const name = unique("broker");
  return inTransaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ email: `${name}@kos.test`, username: name, name: `Broker ${name}`, role: "broker", emailVerified: true })
      .returning({ id: users.id });
    const [broker] = await tx
      .insert(brokers)
      .values({ userId: user.id, name: `Broker ${name}`, isTeam, defaultCommissionBps: rateBps })
      .returning({ id: brokers.id });
    return { userId: user.id, brokerId: broker.id };
  });
}

/** A trip on the boat for the broker: made by `by`, assigned to the broker, and brought by whom `by` may say. */
async function brokersTrip(
  by: StaffActor,
  brokerUserId: string,
  boatId: string,
  broughtByBrokerId: string,
  days = 30
): Promise<string> {
  const made = await runUseCase(
    createTrip,
    {
      customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
      boats: [{ boatId, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      staffUserId: brokerUserId,
      broughtByBrokerId,
      send: { email: false, sms: false },
    },
    by
  );
  return made.tripId;
}

describe("The trip page, as a broker", () => {
  it("carries no brokers to pick and no rate but their own, and no owner's name", async () => {
    const { actor: admin } = await makeStaff();
    const me = await makeBroker(1500);
    const other = await makeBroker(2500);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const asMe: StaffActor = { kind: "STAFF", userId: me.userId, roles: ["broker"] };
    session.user = brokerSession(me.userId);

    // Their own trip, which the team says another broker brought.
    const theirs = await getTripPage(await brokersTrip(admin, me.userId, boat.boatId, other.brokerId));
    expect(theirs.pickers.brokers).toEqual([]);
    expect(theirs.broughtBy).toMatchObject({ brokerId: other.brokerId, rateBps: null, isTeam: null });
    expect(theirs.economics).toBeNull();
    expect(theirs.boats[0]).toMatchObject({
      ownerName: "the owner",
      ownerLabel: "the owner",
      ownerPhone: null,
      ownerAccountId: null,
    });
    // Nor who recorded the owner's answer: on a portal answer, that's the owner's own name.
    expect(theirs.boats[0]).not.toHaveProperty("ownerConfirmedBy");

    // A trip they made is brought in by them, whatever they asked: their own rate is theirs to see.
    const brought = await getTripPage(await brokersTrip(asMe, me.userId, boat.boatId, other.brokerId, 32));
    expect(brought.broughtBy).toMatchObject({ brokerId: me.brokerId, rateBps: 1500, isTeam: false });
    expect(brought.pickers.brokers).toEqual([]);
  });

  it("reads 'the owner' to a team broker too", async () => {
    const team = await makeBroker(1000, true);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const asTeam: StaffActor = { kind: "STAFF", userId: team.userId, roles: ["broker"] };
    session.user = brokerSession(team.userId);
    const page = await getTripPage(await brokersTrip(asTeam, team.userId, boat.boatId, team.brokerId));
    expect(page.boats[0]).toMatchObject({ ownerName: "the owner", ownerLabel: "the owner" });
  });
});
