import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { brokers, commissions, ownerAccountMembers, users } from "@/database/schema";
import { loadBrokerPanel } from "@/features/commissions/queries/broker-panel.reads";
import { canPromoteToCaptain, canPromoteToCrew } from "@/features/profiles/promote-eligibility";
import { assignCaptain, markTripLost, setCrew } from "@/features/trips/use-cases";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  assignToBroker,
  makeBoat,
  makeBroker,
  makeCaptain,
  makeClient,
  makeLogin,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  paidCommissionToday,
  payInFull,
  sessionOf,
  signInForReal,
  tripRow,
  tripWindow,
  unique,
} from "./setup";

/**
 * The person page's view model for what the ⋯ menu and the Broker panel
 * show (getPersonPage), as each viewer gets it:
 * - The Broker panel: an outside broker who signs in has one, on whichever
 *   page is theirs (the guest record's when they have one), with the same
 *   owed and paid as Money > Commissions and only their clients (the Clients
 *   tab); a super admin edits it, an admin reads it. A record that can't earn
 *   gets one line; a former broker keeps it while something's owed; a record
 *   with no login, and an admin's old team record, get none. A broker can't
 *   open the page.
 * - Stop being a captain / Stop being crew: the trips each job they hold
 *   would take them off; after a Stop the page offers Make a captain again.
 * - Delete per viewer: never your own login, a team login a super admin's,
 *   never someone with history.
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  headers: new Headers(),
  /** Statements the viewer is treated as not holding: a staff role without them (none yet). */
  withheld: {} as Record<string, string[]>,
}));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// The person page is read once per request in Next; here every call is a new request.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  type Asked = Parameters<typeof rolesCan>[1];
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  const allowed = (user: SessionUser, asked: Asked) =>
    rolesCan(user.roles, asked) &&
    !Object.entries(asked).some(([key, actions]) =>
      (actions as string[]).some((a) => request.withheld[key]?.includes(a))
    );
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Asked) => {
      const user = me();
      if (!allowed(user, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Asked) => allowed(user, asked),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => request.headers,
  };
});

const { getPersonPage } = await import("@/features/people/people.data");
const { getCommissionsBoard } = await import("@/features/commissions/commissions.data");
const { endJobAction } = await import("@/features/users/promote-user.actions");

const FOUNDER: Role[] = ["admin", "superadmin"];

/** A plain admin signed in for real (Better Auth checks the cookie when Stop takes a role away). */
let admin: SessionUser;
let superAdmin: SessionUser;
let staff: Awaited<ReturnType<typeof makeStaff>>;

/** The page as `viewer` reads it, without the `withheld` statements; a redirect fails the test. */
async function pageOf(id: string, viewer: SessionUser, withheld: Record<string, string[]> = {}) {
  request.user = viewer;
  request.withheld = withheld;
  const result = await getPersonPage(id);
  if (!("page" in result)) throw new Error(`${id} redirected to ${result.redirect}`);
  return result.page;
}

/** A quoted trip `days` from now, with its ref. */
async function quotedTrip(days: number) {
  const boat = await makeBoat();
  const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window: tripWindow(days) });
  return { ...trip, ref: formatTripRef(trip.number) };
}

/** A trip whose guest is the broker's client, given to the broker and paid in full: it owes an estimate. */
async function brokerTrip(brokerId: string): Promise<{ tripId: string }> {
  const trip = await quotedTrip(30);
  await assignToBroker(trip.tripId, brokerId);
  await payInFull(staff.actor, trip.tripId);
  return trip;
}

/** Their broker role taken away and the record retired, as turning Broker off in Access does. */
async function noLongerBroker(b: { userId: string; brokerId: string }): Promise<void> {
  await inTransaction(async (tx) => {
    await tx.update(users).set({ role: "customer" }).where(eq(users.id, b.userId));
    await tx.update(brokers).set({ isActive: false }).where(eq(brokers.id, b.brokerId));
  });
}

beforeAll(async () => {
  const login = await makeLogin({ roles: ["admin"], password: true });
  request.headers = await signInForReal(login.email);
  admin = sessionOf(login.id, ["admin"]);
  superAdmin = sessionOf((await makeStaff(FOUNDER)).userId, FOUNDER);
  staff = await makeStaff();
});

beforeEach(() => {
  request.user = admin;
  request.withheld = {};
});

describe("The Broker panel on the person page", () => {
  it("shows a broker who signs in what Commissions shows and their clients only; a super admin edits it", async () => {
    const broker = await makeBroker({ rateBps: 2000 });
    const other = await makeBroker({ rateBps: 1500 });
    const trip = await brokerTrip(broker.brokerId);
    await brokerTrip(other.brokerId);
    await paidCommissionToday(staff.actor, broker.brokerId, 7_500);
    const plain = await makeClient(broker.brokerId);
    await makeClient(other.brokerId);

    const page = await pageOf(broker.userId, superAdmin);
    expect(page.kind).toBe("user");
    expect(page.roles).toContain("broker");
    expect(page.can.editCommission).toBe(true);
    const panel = page.brokerPanel!;
    expect(panel).toMatchObject({
      brokerId: broker.brokerId,
      show: "earns",
      rateBps: 2000,
      zelleContact: "3055550142",
      notEarning: null,
      clientCount: 2,
      paidThisYearCents: 7_500,
    });
    expect(panel.owedCents).toBeGreaterThan(0);

    // Owed and paid this year are Money > Commissions' figures, and loadBrokerPanel's.
    const row = (await getCommissionsBoard()).brokers.find((b) => b.brokerId === broker.brokerId)!;
    expect(panel.totals).toEqual(row.totals);
    expect(panel.owedCents).toBe(row.totals.owedCents + row.totals.estimateCents);
    const direct = await loadBrokerPanel(
      db,
      { brokerId: broker.brokerId, userId: broker.userId },
      new Date()
    );
    expect(panel.totals).toEqual(direct.totals);

    // The Clients tab: theirs only, the trip's guest with that trip.
    const tripGuest = (await tripRow(trip.tripId))!.customerId;
    expect(panel.clients.map((c) => c.customerId).sort()).toEqual(
      [tripGuest, plain.customerId].sort()
    );
    expect(panel.clients.find((c) => c.customerId === tripGuest)).toMatchObject({
      trips: 1,
      trip: { tripId: trip.tripId },
    });

    // A plain admin reads the same panel and can't edit it.
    const read = await pageOf(broker.userId, admin);
    expect(read.can.editCommission).toBe(false);
    expect(read.brokerPanel).toMatchObject({ show: "earns", clientCount: 2, rateBps: 2000 });
  });

  it("is on the guest record's page when the broker has one", async () => {
    const broker = await makeBroker({ rateBps: 1000 });
    const own = await makeClient(null, { userId: broker.userId });
    request.user = admin;
    for (const id of [broker.userId, broker.brokerId]) {
      expect(await getPersonPage(id)).toEqual({ redirect: `/admin/directory/${own.customerId}` });
    }
    const page = await pageOf(own.customerId, admin);
    expect(page.kind).toBe("customer");
    expect(page.brokerPanel).toMatchObject({ show: "earns", brokerId: broker.brokerId });
  });

  it("gives a record with no login its Details only, and a team record one line", async () => {
    const [record] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({ name: `Coastline ${unique("agency")}`, defaultCommissionBps: 1000 })
        .returning({ id: brokers.id })
    );
    const recordPage = await pageOf(record.id, superAdmin);
    expect(recordPage.kind).toBe("broker");
    expect(recordPage.brokerPanel).toBeNull();
    expect(recordPage.broker).toMatchObject({ id: record.id });

    const team = await makeBroker({ isTeam: true, rateBps: 1000 });
    const teamPage = await pageOf(team.userId, superAdmin);
    expect(teamPage.brokerPanel).toMatchObject({
      show: "team",
      notEarning: "team",
      clientCount: 0,
    });
  });

  it("keeps a former broker's panel while something's owed, and gives an admin's old team record none", async () => {
    const owed = await makeBroker({ rateBps: 2000 });
    await brokerTrip(owed.brokerId);
    const empty = await makeBroker({ rateBps: 2000 });
    await noLongerBroker(owed);
    await noLongerBroker(empty);

    const formerPage = await pageOf(owed.userId, admin);
    expect(formerPage.roles).not.toContain("broker");
    expect(formerPage.brokerPanel).toMatchObject({ show: "former", brokerId: owed.brokerId });
    expect(formerPage.brokerPanel!.owedCents).toBeGreaterThan(0);
    expect((await pageOf(empty.userId, admin)).brokerPanel).toBeNull();

    // A founder's old team record with only a cancelled commission: nothing to show.
    const founder = await makeStaff(FOUNDER);
    const [teamRecord] = await inTransaction((tx) =>
      tx
        .insert(brokers)
        .values({
          userId: founder.userId,
          name: "Founder",
          isTeam: true,
          defaultCommissionBps: 1000,
        })
        .returning({ id: brokers.id })
    );
    const cancelled = await quotedTrip(25);
    await inTransaction((tx) =>
      tx.insert(commissions).values({
        tripId: cancelled.tripId,
        brokerId: teamRecord.id,
        role: "BROUGHT",
        rateBps: 1000,
        amountCents: 5_000,
        status: "CANCELLED",
      })
    );
    expect((await pageOf(founder.userId, superAdmin)).brokerPanel).toBeNull();
  });

  it("is the team's: a broker can't open a person page", async () => {
    const broker = await makeBroker({ rateBps: 1000 });
    request.user = sessionOf(broker.userId, ["broker"]);
    await expect(getPersonPage(broker.userId)).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("Stop being a captain / Stop being crew on the person page", () => {
  it("lists the trips each job they hold would come off, and nothing for one they don't", async () => {
    const person = await makeCaptain({ roles: ["captain", "crew"] });
    const open = await quotedTrip(60);
    await runUseCase(
      assignCaptain,
      { tripBoatId: open.tripBoatId, captainUserId: person.userId },
      staff.actor
    );
    const lost = await quotedTrip(45);
    await runUseCase(
      assignCaptain,
      { tripBoatId: lost.tripBoatId, captainUserId: person.userId },
      staff.actor
    );
    await runUseCase(markTripLost, { tripId: lost.tripId, reason: "PRICE" }, staff.actor);
    const booked = await quotedTrip(30);
    await payInFull(staff.actor, booked.tripId);
    await runUseCase(
      setCrew,
      { tripBoatId: booked.tripBoatId, crew: [{ userId: person.userId, role: null }] },
      staff.actor
    );

    const page = await pageOf(person.userId, admin);
    expect(page.account?.roles).toEqual(expect.arrayContaining(["captain", "crew"]));
    expect(page.jobs.captain).toEqual([
      expect.objectContaining({ tripId: open.tripId, tripBoatId: open.tripBoatId, ref: open.ref }),
    ]);
    expect(page.jobs.captain![0].day).toMatch(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}/);
    expect(page.jobs.crew).toEqual([
      expect.objectContaining({ tripId: booked.tripId, ref: booked.ref }),
    ]);
    // An active captain and crew: the ⋯ offers Stop, not Make.
    expect(canPromoteToCaptain(page.account!.captainStatus, true)).toBe(false);
    expect(canPromoteToCrew(page.account!.crewStatus, true)).toBe(false);

    // Neither job: no lists, and Make a captain / Make crew show.
    const guest = await makeLogin();
    const plain = await pageOf(guest.id, admin);
    expect(plain.jobs).toEqual({ captain: null, crew: null });
    expect(canPromoteToCaptain(plain.account!.captainStatus, false)).toBe(true);

    // A captain on nothing upcoming: an empty list, so the dialog has no trips to warn about.
    const idle = await makeCaptain();
    expect((await pageOf(idle.userId, admin)).jobs).toEqual({ captain: [], crew: null });
  });

  it("after Stop being a captain, the page has no Stop and offers Make a captain again", async () => {
    const captain = await makeCaptain();
    const trip = await quotedTrip(50);
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: captain.userId },
      staff.actor
    );
    expect((await pageOf(captain.userId, admin)).jobs.captain?.map((j) => j.ref)).toEqual([
      trip.ref,
    ]);

    request.user = admin;
    expect(await endJobAction(captain.userId, "captain")).toMatchObject({
      success: true,
      data: { trips: [trip.ref] },
    });

    const after = await pageOf(captain.userId, admin);
    expect(after.account?.roles).not.toContain("captain");
    expect(after.account?.captainStatus).toBe("INACTIVE");
    expect(after.jobs).toEqual({ captain: null, crew: null });
    expect(canPromoteToCaptain(after.account!.captainStatus, false)).toBe(true);
  });
});

describe("Delete and the Broker panel's edit, per viewer", () => {
  it("never offers your own login, leaves a team login to a super admin, and keeps anyone with history", async () => {
    // A login with nothing on it: an admin may delete it.
    const guest = await makeLogin();
    expect((await pageOf(guest.id, admin)).can.delete).toBe(true);

    // An admin's login: a super admin's to delete, never their own.
    const colleague = await makeStaff();
    expect((await pageOf(colleague.userId, admin)).can.delete).toBe(false);
    expect((await pageOf(colleague.userId, superAdmin)).can.delete).toBe(true);
    const self = sessionOf(colleague.userId, ["admin"]);
    const own = await pageOf(colleague.userId, self);
    expect(own.can).toMatchObject({ delete: false, isSelf: true });
    // Your own name and phone, never your own sign-in email: Account settings changes it, with a code.
    expect(own.can).toMatchObject({ editLogin: true, editLoginEmail: false });
    expect((await pageOf(colleague.userId, superAdmin)).can.editLoginEmail).toBe(true);

    // A captain on a trip has history.
    const captain = await makeCaptain();
    const trip = await quotedTrip(40);
    await runUseCase(
      assignCaptain,
      { tripBoatId: trip.tripBoatId, captainUserId: captain.userId },
      staff.actor
    );
    expect((await pageOf(captain.userId, superAdmin)).can.delete).toBe(false);

    // A guest record with a trip stays.
    const tripGuest = (await tripRow(trip.tripId))!.customerId;
    expect((await pageOf(tripGuest, superAdmin)).can.delete).toBe(false);

    // The rate and Zelle: a super admin's only.
    expect((await pageOf(guest.id, admin)).can.editCommission).toBe(false);
    expect((await pageOf(guest.id, superAdmin)).can.editCommission).toBe(true);
  });

  it("leaves the login of someone on an owner's team to owner:members (an admin's), as the doors do", async () => {
    const person = await makeLogin();
    const { ownerAccountId } = await makeOwner();
    await inTransaction((tx) =>
      tx.insert(ownerAccountMembers).values({ ownerAccountId, userId: person.id, role: "OWNER" })
    );
    // An admin and a super admin change it, as today.
    for (const viewer of [admin, superAdmin]) {
      expect((await pageOf(person.id, viewer)).can).toMatchObject({
        editLogin: true,
        editLoginEmail: true,
      });
    }
    // Staff without owner:members don't.
    expect((await pageOf(person.id, admin, { owner: ["members"] })).can).toMatchObject({
      editLogin: false,
      editLoginEmail: false,
    });
  });

  it("offers Make a captain, Make crew and Stop as the door allows (crewJobsLockedFor)", async () => {
    const guest = await makeLogin();
    const colleague = await makeStaff();
    const opsLogin = await makeLogin({ roles: ["ops"] });
    const ops = sessionOf(opsLogin.id, ["ops"]);

    // An admin and a super admin: any login, a staff one and their own included.
    for (const viewer of [admin, superAdmin]) {
      expect((await pageOf(guest.id, viewer)).can.crewJobs).toBe(true);
      expect((await pageOf(colleague.userId, viewer)).can.crewJobs).toBe(true);
    }
    expect(
      (await pageOf(colleague.userId, sessionOf(colleague.userId, ["admin"]))).can.crewJobs
    ).toBe(true);

    // Operations: a guest's login, never a staff one or their own.
    expect((await pageOf(guest.id, ops)).can.crewJobs).toBe(true);
    expect((await pageOf(colleague.userId, ops)).can.crewJobs).toBe(false);
    expect((await pageOf(opsLogin.id, ops)).can.crewJobs).toBe(false);
  });
});
