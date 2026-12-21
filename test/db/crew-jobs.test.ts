import { and, asc, eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import {
  captainProfiles,
  crewProfiles,
  events,
  tripBoatCrew,
  tripBoats,
  trips,
  users,
} from "@/database/schema";
import { captainChoices, nearWindow } from "@/features/crew/domain/captain-fit";
import {
  listAssignableCaptains,
  listCaptainTripsBetween,
} from "@/features/crew/queries/captains.reads";
import { licenseExpiryDay } from "@/features/profiles/captain-license";
import { canPromoteToCaptain, canPromoteToCrew } from "@/features/profiles/promote-eligibility";
import { upcomingJobsFrom } from "@/features/profiles/upcoming-jobs";
import { listUpcomingJobBoats } from "@/features/trips/queries/trip-boats.reads";
import { assignCaptain, markTripLost, setCrew } from "@/features/trips/use-cases";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import { parseRoles, type Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  eventsOf,
  makeBoat,
  makeLogin,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  messagesKeyed,
  payInFull,
  refigure,
  sessionOf,
  tripBoatsOf,
  tripRow,
  tripWindow,
} from "./setup";

/**
 * Captains and crew, made and stopped by a plain admin through the doors
 * (an admin, not only a super admin, may). The app writes the role itself
 * (user-access.service.ts, after the door's CREW_JOBS check); only the
 * session the doors read is a stand-in.
 * - Operations make captains and crew too, but only on a login they may
 *   change: never a super admin's or another staff login, an owner's
 *   team's, or their own. An admin still may on any of them.
 * - Make a captain asks for notes only; the trip still refuses a captain
 *   with no license expiry until Captain details has one.
 * - Stop being a captain or crew takes them off trips that haven't started on
 *   open trips (the captain is told), sets the profile INACTIVE with the
 *   license and notes kept, removes the role and logs it; Make a captain or
 *   Make crew then works again.
 * - The crew page lists a crew member's own booked trips from now.
 */

const request = vi.hoisted(() => ({
  user: null as SessionUser | null,
  headers: new Headers(),
}));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => request.headers,
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  const me = () => {
    if (!request.user) throw new Denied("Not authenticated", 401);
    return request.user;
  };
  return {
    assertSignedIn: async () => me(),
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      const user = me();
      if (!rolesCan(user.roles, asked)) throw new Denied();
      return user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
    hasRole: (user: SessionUser, role: Role) => user.roles.includes(role),
    authRequestHeaders: async () => request.headers,
  };
});

const profiles = await import("@/features/profiles/profiles.data");
const { endJobAction } = await import("@/features/users/promote-user.actions");
const { getMyCrewTrips } = await import("@/features/profile/profile.data");
const { userService } = await import("@/features/users/user.service");

const MIAMI = "America/New_York";
const YEAR_MS = 365 * 86_400_000;

let adminSession: SessionUser;
let staff: Awaited<ReturnType<typeof makeStaff>>;

async function rolesOf(userId: string): Promise<Role[]> {
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.id, userId));
  return parseRoles(row.role);
}

async function captainProfileOf(userId: string) {
  const [row] = await db.select().from(captainProfiles).where(eq(captainProfiles.userId, userId));
  return row ?? null;
}

async function crewProfileOf(userId: string) {
  const [row] = await db.select().from(crewProfiles).where(eq(crewProfiles.userId, userId));
  return row ?? null;
}

/** The person's own log lines of one type, oldest first. */
async function personEvents(userId: string, type: string) {
  return db
    .select({ summary: events.summary })
    .from(events)
    .where(and(eq(events.subjectUserId, userId), eq(events.type, type)))
    .orderBy(asc(events.createdAt));
}

/** A quoted trip on its own owner's boat, `days` from now. */
async function quotedTrip(days: number) {
  const { ownerAccountId } = await makeOwner();
  const boat = await makeBoat({ ownerAccountId });
  const window = tripWindow(days);
  const trip = await makeQuotedTrip(staff.actor, boat.boatId, { window });
  return { ...trip, window, ref: formatTripRef(trip.number) };
}

/** A quoted trip paid in full: Reserved (with a captain on every boat, Confirmed). */
async function bookedTrip(days: number) {
  const trip = await quotedTrip(days);
  await payInFull(staff.actor, trip.tripId);
  return trip;
}

const putOn = (tripBoatId: string, captainUserId: string) =>
  runUseCase(assignCaptain, { tripBoatId, captainUserId }, staff.actor);

const crewOn = (tripBoatId: string, ...ids: string[]) =>
  runUseCase(
    setCrew,
    { tripBoatId, crew: ids.map((userId) => ({ userId, role: null })) },
    staff.actor
  );

/** A day `years` from now, as Captain details takes it. */
const licenseDay = (years: number) => localDate(new Date(Date.now() + years * YEAR_MS), MIAMI);

beforeAll(async () => {
  // A plain admin. Nothing here goes through Better Auth: the doors write captain and crew themselves.
  const admin = await makeLogin({ roles: ["admin"] });
  adminSession = sessionOf(admin.id, ["admin"]);
  staff = await makeStaff();
});

beforeEach(() => {
  request.user = adminSession;
});

describe("Make a captain", () => {
  it("asks for notes only, and the trip refuses them until a license expiry is on file", async () => {
    const person = await makeLogin();
    await expect(
      profiles.promoteToCaptain(person.id, { adminNotes: "Knows the Keys" })
    ).resolves.toBeNull();
    expect(await rolesOf(person.id)).toEqual(["captain"]);
    expect(await captainProfileOf(person.id)).toMatchObject({
      status: "ACTIVE",
      licenseExpiry: null,
      licenseType: null,
      adminNotes: "Knows the Keys",
      verifiedByUserId: adminSession.id,
    });
    expect(await personEvents(person.id, EVENT_TYPES.ROLES_CHANGED)).toEqual([
      { summary: "Roles changed: added Captain" },
    ]);

    const trip = await quotedTrip(30);
    const refused = await putOn(trip.tripBoatId, person.id).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(RuleError);
    expect((refused as RuleError).violations).toContainEqual(
      expect.objectContaining({
        code: "LICENSE_UNKNOWN",
        message: expect.stringContaining("license expiry isn't on file"),
      })
    );
    const slot = {
      tripBoatId: trip.tripBoatId,
      ...trip.window,
      guestCount: 6,
      timezone: MIAMI,
      today: localDate(new Date(), MIAMI),
    };
    const near = nearWindow(trip.window);
    const picker = captainChoices(
      await listAssignableCaptains(db),
      slot,
      await listCaptainTripsBetween(db, near.from, near.to)
    );
    expect(picker.find((c) => c.userId === person.id)?.fit).toEqual({
      status: "unlicensed",
      reason: "No license expiry on file",
    });

    await profiles.updateCaptainDetails(person.id, { licenseExpiry: licenseDay(2) });
    await putOn(trip.tripBoatId, person.id);
    expect((await tripBoatsOf(trip.tripId))[0]?.captainUserId).toBe(person.id);
  });

  it("is refused while they're an active captain, and an old caller's license fields are dropped", async () => {
    const person = await makeLogin();
    await profiles.promoteToCaptain(person.id, { uscgLicensed: true, licenseExpiry: "2030-01-01" });
    expect((await captainProfileOf(person.id))?.licenseExpiry).toBeNull();
    await expect(profiles.promoteToCaptain(person.id, {})).rejects.toThrow(
      "This user already has a captain profile."
    );
    await expect(profiles.promoteToCrew(person.id, {})).resolves.toBeNull();
    await expect(profiles.promoteToCrew(person.id, {})).rejects.toThrow(
      "This user already has a crew profile."
    );
  });
});

describe("Stop being a captain", () => {
  it("takes them off upcoming trips only, keeps the license, and Make a captain brings them back", async () => {
    const captain = await makeLogin();
    await profiles.promoteToCaptain(captain.id, { adminNotes: "Knows the Keys" });
    await profiles.updateCaptainDetails(captain.id, {
      licenseType: "USCG Master",
      licenseExpiry: licenseDay(2),
    });
    const licensed = await captainProfileOf(captain.id);

    const confirmed = await bookedTrip(30);
    await putOn(confirmed.tripBoatId, captain.id);
    expect((await tripRow(confirmed.tripId))?.stage).toBe("CONFIRMED");
    const quoted = await quotedTrip(60);
    await putOn(quoted.tripBoatId, captain.id);
    const lost = await quotedTrip(45);
    await putOn(lost.tripBoatId, captain.id);
    await runUseCase(markTripLost, { tripId: lost.tripId, reason: "PRICE" }, staff.actor);

    // What the dialog lists: the two open trips, not the Lost one.
    const listed = upcomingJobsFrom(
      await listUpcomingJobBoats(db, captain.id, "captain", new Date()),
      new Date()
    );
    expect(listed.map((j) => j.ref).sort()).toEqual([confirmed.ref, quoted.ref].sort());
    // Once a trip has started, it isn't upcoming: it keeps its captain as history.
    const afterFirstStarts = new Date(confirmed.window.startsAt.getTime() + 60_000);
    expect(
      (await listUpcomingJobBoats(db, captain.id, "captain", afterFirstStarts)).map((b) => b.tripId)
    ).toEqual([quoted.tripId]);

    const result = await endJobAction(captain.id, "captain");
    const refs = [confirmed, quoted].sort((a, b) => a.number - b.number).map((t) => t.ref);
    expect(result).toEqual({
      success: true,
      data: { trips: refs },
      message: `No longer a captain. Taken off ${refs[0]} and ${refs[1]}: each needs a new captain.`,
    });

    for (const trip of [confirmed, quoted]) {
      expect(await tripBoatsOf(trip.tripId)).toEqual([
        expect.objectContaining({ captainUserId: null, captainCostCents: null }),
      ]);
      expect((await eventsOf(trip.tripId, EVENT_TYPES.CAPTAIN_ASSIGNED)).at(-1)?.summary).toBe(
        "Captain removed"
      );
      // Told they're off it, the way a removal by hand tells them.
      const told = (await messagesKeyed(`captain_off:${trip.tripBoatId}:${captain.id}:`)).filter(
        (m) => m.channel === "EMAIL"
      );
      expect(told).toEqual([
        expect.objectContaining({ template: "captain.trip_cancelled", toAddress: captain.email }),
      ]);
    }
    // A Confirmed trip that lost its captain stays Confirmed and needs a new one.
    expect((await tripRow(confirmed.tripId))?.stage).toBe("CONFIRMED");
    // The Lost trip keeps its captain.
    expect((await tripBoatsOf(lost.tripId))[0]?.captainUserId).toBe(captain.id);

    expect(await rolesOf(captain.id)).toEqual(["customer"]);
    expect(await captainProfileOf(captain.id)).toMatchObject({
      status: "INACTIVE",
      licenseType: "USCG Master",
      licenseExpiry: licensed?.licenseExpiry,
      adminNotes: "Knows the Keys",
    });
    expect(await personEvents(captain.id, EVENT_TYPES.ROLES_CHANGED)).toEqual([
      { summary: "Roles changed: added Captain" },
      { summary: "Roles changed: removed Captain" },
    ]);
    expect((await listAssignableCaptains(db)).some((c) => c.userId === captain.id)).toBe(false);
    // The ⋯ menu offers Make a captain again, and saving it works.
    expect(canPromoteToCaptain("INACTIVE", false)).toBe(true);

    await expect(profiles.promoteToCaptain(captain.id, {})).resolves.toBeNull();
    expect(await rolesOf(captain.id)).toEqual(["captain"]);
    const back = await captainProfileOf(captain.id);
    expect(back).toMatchObject({
      status: "ACTIVE",
      licenseType: "USCG Master",
      adminNotes: "Knows the Keys",
    });
    expect(licenseExpiryDay(back!.licenseExpiry!)).toBe(licenseExpiryDay(licensed!.licenseExpiry!));
    expect((await listAssignableCaptains(db)).some((c) => c.userId === captain.id)).toBe(true);
  });

  it("leaves a trip hidden until paid and a boat taken off its trip alone", async () => {
    const captain = await makeLogin();
    await profiles.promoteToCaptain(captain.id, {});
    await profiles.updateCaptainDetails(captain.id, { licenseExpiry: licenseDay(2) });
    const hidden = await quotedTrip(30);
    await putOn(hidden.tripBoatId, captain.id);
    const dropped = await quotedTrip(40);
    await putOn(dropped.tripBoatId, captain.id);
    await inTransaction(async (tx) => {
      // Instant Book in checkout: not on the board until it's paid.
      await tx
        .update(trips)
        .set({ hiddenUntilPaid: true, bookedVia: "INSTANT_BOOK" })
        .where(eq(trips.id, hidden.tripId));
      await tx
        .update(tripBoats)
        .set({ removedAt: new Date(), removedReason: "Owner said no" })
        .where(eq(tripBoats.id, dropped.tripBoatId));
    });
    await refigure(dropped.tripId);

    expect(await listUpcomingJobBoats(db, captain.id, "captain", new Date())).toEqual([]);
    expect(await profiles.endJob({ userId: captain.id, job: "captain" })).toEqual({ trips: [] });
    expect((await tripBoatsOf(hidden.tripId))[0]?.captainUserId).toBe(captain.id);
    expect((await tripBoatsOf(dropped.tripId))[0]?.captainUserId).toBe(captain.id);
    expect(await rolesOf(captain.id)).toEqual(["customer"]);
  });

  it("with no trips, only the role and the profile change, and they can still be deleted", async () => {
    const person = await makeLogin();
    await profiles.promoteToCaptain(person.id, {});
    expect(await profiles.endJob({ userId: person.id, job: "captain" })).toEqual({ trips: [] });
    expect(await rolesOf(person.id)).toEqual(["customer"]);
    expect((await captainProfileOf(person.id))?.status).toBe("INACTIVE");
    expect(await userService.hasNoRecords(person.id)).toBe(true);
  });

  it("keeps their other roles", async () => {
    const person = await makeLogin({ roles: ["broker", "captain", "crew"] });
    await inTransaction((tx) =>
      tx.insert(captainProfiles).values({ userId: person.id, status: "ACTIVE" })
    );
    await profiles.endJob({ userId: person.id, job: "captain" });
    expect(await rolesOf(person.id)).toEqual(["broker", "crew"]);
  });
});

describe("Stop being crew", () => {
  it("takes them off the upcoming boat's crew only, and Make crew brings them back", async () => {
    const deckhand = await makeLogin();
    await profiles.promoteToCrew(deckhand.id, { adminNotes: "Stew" });
    const other = await makeLogin();
    await profiles.promoteToCrew(other.id, {});

    const booked = await bookedTrip(30);
    await crewOn(booked.tripBoatId, deckhand.id, other.id);
    const lost = await quotedTrip(45);
    await crewOn(lost.tripBoatId, deckhand.id);
    await runUseCase(markTripLost, { tripId: lost.tripId, reason: "PRICE" }, staff.actor);

    const result = await endJobAction(deckhand.id, "crew");
    expect(result).toMatchObject({
      success: true,
      data: { trips: [booked.ref] },
      message: `No longer crew. Taken off ${booked.ref}.`,
    });

    const crewOf = (tripBoatId: string) =>
      db
        .select({ userId: tripBoatCrew.userId })
        .from(tripBoatCrew)
        .where(eq(tripBoatCrew.tripBoatId, tripBoatId));
    expect(await crewOf(booked.tripBoatId)).toEqual([{ userId: other.id }]);
    expect(await crewOf(lost.tripBoatId)).toEqual([{ userId: deckhand.id }]);
    expect((await eventsOf(booked.tripId, EVENT_TYPES.CREW_CHANGED)).at(-1)?.summary).toBe(
      "Crew: 1 on board"
    );
    expect(await rolesOf(deckhand.id)).toEqual(["customer"]);
    expect(await crewProfileOf(deckhand.id)).toMatchObject({
      status: "INACTIVE",
      adminNotes: "Stew",
    });
    expect(await personEvents(deckhand.id, EVENT_TYPES.ROLES_CHANGED)).toEqual([
      { summary: "Roles changed: added Crew" },
      { summary: "Roles changed: removed Crew" },
    ]);

    // Stopped, they can't be put on a boat, even before the role is gone (Stop's profile is INACTIVE first).
    await inTransaction((tx) =>
      tx.update(users).set({ role: "crew" }).where(eq(users.id, deckhand.id))
    );
    const refused = await crewOn(booked.tripBoatId, other.id, deckhand.id).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(RuleError);
    expect((refused as RuleError).violations).toEqual([
      expect.objectContaining({ code: "CREW_INACTIVE" }),
    ]);
    expect(await crewOf(booked.tripBoatId)).toEqual([{ userId: other.id }]);
    await inTransaction((tx) =>
      tx.update(users).set({ role: "customer" }).where(eq(users.id, deckhand.id))
    );

    expect(canPromoteToCrew("INACTIVE", false)).toBe(true);
    await expect(profiles.promoteToCrew(deckhand.id, {})).resolves.toBeNull();
    expect(await crewProfileOf(deckhand.id)).toMatchObject({
      status: "ACTIVE",
      adminNotes: "Stew",
    });
    expect(await rolesOf(deckhand.id)).toEqual(["crew"]);
  });
});

describe("who may stop someone", () => {
  it("Operations can't make a staff login a captain, or touch their own, and an admin still can", async () => {
    const ops = await makeLogin({ roles: ["ops"] });
    const founder = await makeLogin({ roles: ["admin", "superadmin"] });
    const otherStaff = await makeLogin({ roles: ["finance"] });
    request.user = sessionOf(ops.id, ["ops"]);
    for (const login of [founder, otherStaff, ops]) {
      await expect(profiles.promoteToCaptain(login.id, {}), login.email).rejects.toBeInstanceOf(
        AccessDenied
      );
      await expect(profiles.promoteToCrew(login.id, {}), login.email).rejects.toBeInstanceOf(
        AccessDenied
      );
    }
    expect(await rolesOf(founder.id)).toEqual(["admin", "superadmin"]);
    expect(await rolesOf(otherStaff.id)).toEqual(["finance"]);
    expect(await rolesOf(ops.id)).toEqual(["ops"]);
    expect(await captainProfileOf(founder.id)).toBeNull();
    expect(await personEvents(founder.id, EVENT_TYPES.ROLES_CHANGED)).toEqual([]);

    // A guest's login is theirs to make a captain, and to stop.
    const guest = await makeLogin();
    await profiles.promoteToCaptain(guest.id, {});
    expect(await rolesOf(guest.id)).toEqual(["captain"]);
    await expect(profiles.endJob({ userId: guest.id, job: "captain" })).resolves.toEqual({
      trips: [],
    });
    expect(await rolesOf(guest.id)).toEqual(["customer"]);

    // An admin may on a founder's login, as before.
    request.user = adminSession;
    await profiles.promoteToCaptain(founder.id, {});
    expect(await rolesOf(founder.id)).toEqual(["admin", "superadmin", "captain"]);
    await profiles.endJob({ userId: founder.id, job: "captain" });
    expect(await rolesOf(founder.id)).toEqual(["admin", "superadmin"]);
  });

  it("a broker can't, and nothing changes", async () => {
    const captain = await makeLogin();
    await profiles.promoteToCaptain(captain.id, {});
    const broker = await makeLogin({ roles: ["broker"] });
    request.user = sessionOf(broker.id, ["broker"]);
    await expect(profiles.endJob({ userId: captain.id, job: "captain" })).rejects.toBeInstanceOf(
      AccessDenied
    );
    const refused = await endJobAction(captain.id, "captain");
    expect(refused.success).toBe(false);
    expect(await rolesOf(captain.id)).toEqual(["captain"]);
    expect((await captainProfileOf(captain.id))?.status).toBe("ACTIVE");
  });
});

describe("the crew page", () => {
  it("lists a crew member's own booked trips from now", async () => {
    const deckhand = await makeLogin();
    await profiles.promoteToCrew(deckhand.id, {});
    const booked = await bookedTrip(30);
    await crewOn(booked.tripBoatId, deckhand.id);
    const quoted = await quotedTrip(35);
    await crewOn(quoted.tripBoatId, deckhand.id);
    // Booked, but they aren't on it.
    await bookedTrip(40);

    request.user = { ...sessionOf(deckhand.id, ["crew"]), isCrew: true };
    expect((await getMyCrewTrips()).map((t) => t.id)).toEqual([booked.tripBoatId]);

    const guest = await makeLogin();
    request.user = sessionOf(guest.id, ["customer"]);
    await expect(getMyCrewTrips()).rejects.toBeInstanceOf(AccessDenied);
  });
});
