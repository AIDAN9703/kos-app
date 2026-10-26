import { describe, expect, it, vi } from "vitest";
import { brokers, users } from "@/database/schema";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeOwner, tripWindow, unique } from "./setup";

/**
 * The trip page as an outside broker gets it (PORTALS 5.1, 8.3, section 9):
 * no other broker's rate in the pickers or on Brought by, and "the owner" in
 * place of the owner's name, so they can't go around KOS. Their own rate
 * shows on a trip they brought.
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
    twoFactorEnabled: false,
    roles: ["broker"],
    isAdmin: false,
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

async function brokersTrip(
  actorUserId: string,
  boatId: string,
  broughtByBrokerId: string,
  days = 30
): Promise<string> {
  const actor: StaffActor = { kind: "STAFF", userId: actorUserId, roles: ["broker"] };
  const made = await runUseCase(
    createTrip,
    {
      customer: { name: "Test Guest", email: `${unique("customer")}@guests.test`, source: "staff" },
      boats: [{ boatId, ...tripWindow(days), guestCount: 6 }],
      channel: "PHONE",
      broughtByBrokerId,
      send: { email: false, sms: false },
    },
    actor
  );
  return made.tripId;
}

describe("The trip page, as an outside broker", () => {
  it("carries no broker's rate but their own, and no owner's name", async () => {
    const me = await makeBroker(1500);
    const other = await makeBroker(2500);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    session.user = brokerSession(me.userId);

    // Their own trip, brought by another broker.
    const theirs = await getTripPage(await brokersTrip(me.userId, boat.boatId, other.brokerId));
    expect(theirs.pickers.brokers.length).toBeGreaterThan(0);
    expect(theirs.pickers.brokers.every((b) => b.defaultCommissionBps === null)).toBe(true);
    expect(theirs.broughtBy).toMatchObject({ brokerId: other.brokerId, rateBps: null, isTeam: null });
    expect(theirs.economics).toBeNull();
    expect(theirs.boats[0]).toMatchObject({ ownerName: "the owner", ownerLabel: "the owner", ownerPhone: null });

    // A trip they brought: their own rate is theirs to see.
    const brought = await getTripPage(await brokersTrip(me.userId, boat.boatId, me.brokerId, 32));
    expect(brought.broughtBy).toMatchObject({ brokerId: me.brokerId, rateBps: 1500, isTeam: false });
    expect(brought.pickers.brokers.every((b) => b.defaultCommissionBps === null)).toBe(true);
  });

  it("shows a team broker the owner's name on their own trip", async () => {
    const team = await makeBroker(1000, true);
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    session.user = brokerSession(team.userId);
    const page = await getTripPage(await brokersTrip(team.userId, boat.boatId, team.brokerId));
    expect(page.boats[0].ownerName).not.toBe("the owner");
  });
});
