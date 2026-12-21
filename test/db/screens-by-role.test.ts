import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { tripBoats } from "@/database/schema";
import { saleMovesOwnerPay } from "@/features/boats/queries/boat-page.reads";
import { localDate } from "@/shared/domain/local-time";
import { formatTripRef } from "@/shared/domain/trip-ref";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { inTransaction } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  newPhone,
  sessionOf,
  tripWindow,
  unique,
} from "./setup";

/**
 * Screens follow permissions (staff roles spec), at the doors that feed them:
 * - Search asks kind by kind: admins and Operations find trips, people and
 *   boats; Finance finds trips and people but no boats (no boat page);
 *   Marketing finds nothing (its bar goes to its pages only).
 * - The Calendar and the Trips list start trips only for a role that may
 *   (trip:create): admins and Operations, never Finance. Find a free boat
 *   answers everyone the Calendar opens for, Finance included (only its
 *   New trip is trip:create's); Marketing is refused.
 * - A lead's Build the trip is offered only to a role that starts trips.
 * - The boat page says whether a sale would move owner pay (a yes or no),
 *   so Set owner is offered to a role without owner:move-boats only when it
 *   wouldn't.
 * Written against the fixtures in ./setup and not yet run (npm run test:db).
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@vercel/functions", () => ({ waitUntil: (work: Promise<unknown>) => work }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}));
// Each read here is its own request: React's per-request cache would hand back the first one.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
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
    authRequestHeaders: async () => new Headers(),
  };
});

const { searchAdmin } = await import("@/features/admin/admin-search.data");
const { getFleetCalendar } = await import("@/features/availability/fleet-calendar.data");
const { findFreeBoats } = await import("@/features/availability/free-boats.data");
const { getPipeline } = await import("@/features/pipeline/pipeline.data");
const { getInquiryPage, saveLead } = await import("@/features/inquiries/inquiries.data");
const { getBoatPageExtras } = await import("@/features/boats/boat-page.data");

const MIAMI = "America/New_York";

/** A login with these roles, signed in as the doors see it. */
async function signInAs(roles: Role[]): Promise<void> {
  const staff = await makeStaff(roles);
  request.user = sessionOf(staff.userId, roles);
}

/** A KOS fleet boat with a quoted trip on it, made by an admin. */
async function boatWithTrip() {
  const admin = await makeStaff();
  const boat = await makeBoat();
  const trip = await makeQuotedTrip(admin.actor, boat.boatId);
  return { boat, trip };
}

describe("search, kind by kind", () => {
  it("finds a boat by name for admins and Operations, never for Finance", async () => {
    const { boat } = await boatWithTrip();
    for (const roles of [["admin"], ["superadmin"], ["ops"]] as Role[][]) {
      await signInAs(roles);
      const hits = await searchAdmin(boat.name);
      expect(
        hits.some((h) => h.kind === "boat" && h.id === boat.boatId),
        roles.join(",")
      ).toBe(true);
    }
    await signInAs(["finance"]);
    expect((await searchAdmin(boat.name)).filter((h) => h.kind === "boat")).toEqual([]);
  });

  it("finds a trip by its number for admins, Operations and Finance", async () => {
    const { trip } = await boatWithTrip();
    for (const roles of [["admin"], ["ops"], ["finance"]] as Role[][]) {
      await signInAs(roles);
      const hits = await searchAdmin(formatTripRef(trip.number));
      expect(
        hits.some((h) => h.kind === "trip" && h.id === trip.tripId),
        roles.join(",")
      ).toBe(true);
    }
  });

  it("finds the guest's record for Operations and Finance", async () => {
    const { trip } = await boatWithTrip();
    for (const roles of [["ops"], ["finance"]] as Role[][]) {
      await signInAs(roles);
      const hits = await searchAdmin(trip.customerEmail);
      expect(
        hits.some((h) => h.kind === "person"),
        roles.join(",")
      ).toBe(true);
    }
  });

  it("finds nothing for Marketing, whose role reads no trips, people or boats", async () => {
    const { boat, trip } = await boatWithTrip();
    await signInAs(["marketing"]);
    expect(await searchAdmin(boat.name)).toEqual([]);
    expect(await searchAdmin(formatTripRef(trip.number))).toEqual([]);
    expect(await searchAdmin(trip.customerEmail)).toEqual([]);
  });

  it("still refuses anyone outside the staff portal", async () => {
    await signInAs(["broker"]);
    await expect(searchAdmin("anything")).rejects.toBeInstanceOf(AccessDenied);
  });
});

describe("starting trips from the Calendar and Trips", () => {
  it("starts trips for admins and Operations, and only shows them to Finance", async () => {
    const { boat } = await boatWithTrip();
    const asked = {
      from: localDate(tripWindow(30).startsAt, MIAMI),
      range: "14",
      boatIds: [boat.boatId],
    };
    for (const [roles, starts] of [
      [["admin"], true],
      [["superadmin"], true],
      [["ops"], true],
      [["finance"], false],
    ] as [Role[], boolean][]) {
      await signInAs(roles);
      expect((await getFleetCalendar(asked)).startsTrips, roles.join(",")).toBe(starts);
      expect((await getPipeline({}, "admin")).canCreate, roles.join(",")).toBe(starts);
    }
    await signInAs(["marketing"]);
    await expect(getFleetCalendar(asked)).rejects.toBeInstanceOf(AccessDenied);
  });

  it("finds a free boat for everyone the Calendar opens for, Finance with the economics too", async () => {
    const { boat } = await boatWithTrip();
    const raw = {
      date: localDate(tripWindow(45).startsAt, MIAMI),
      start: "10:00",
      length: "4",
      guests: 2,
      regionId: "miami",
    };
    for (const [roles, economics] of [
      [["admin"], true],
      [["ops"], false],
      [["finance"], true],
    ] as [Role[], boolean][]) {
      await signInAs(roles);
      const found = await findFreeBoats(raw, "admin");
      expect(found.canSeeEconomics, roles.join(",")).toBe(economics);
      expect(
        [...found.free, ...found.busy].some((b) => b.boatId === boat.boatId),
        roles.join(",")
      ).toBe(true);
    }
    await signInAs(["marketing"]);
    await expect(findFreeBoats(raw, "admin")).rejects.toBeInstanceOf(AccessDenied);
  });

  it("offers a lead's Build the trip to admins and Operations, never to Finance", async () => {
    await signInAs(["admin"]);
    const n = unique("lead");
    const lead = await saveLead({
      customer: {
        name: `Guest ${n}`,
        email: `${n}@guests.test`,
        phone: newPhone(),
        source: "staff",
      },
      source: "PHONE",
    });
    expect((await getInquiryPage(lead.inquiryId)).canBuild).toBe(true);
    await signInAs(["ops"]);
    expect((await getInquiryPage(lead.inquiryId)).canBuild).toBe(true);
    await signInAs(["finance"]);
    expect((await getInquiryPage(lead.inquiryId)).canBuild).toBe(false);
  });
});

describe("whether selling a boat would move owner pay", () => {
  /** Sets (or clears) a trip boat's owner pay, as a decision staff made. */
  async function setOwnerPay(tripBoatId: string, cents: number | null) {
    await inTransaction((tx) =>
      tx
        .update(tripBoats)
        .set({ ownerPayCents: cents, ownerPaySetAt: cents === null ? null : new Date() })
        .where(eq(tripBoats.id, tripBoatId))
    );
  }

  it("says yes only while an open trip still to start has owner pay on the boat", async () => {
    const admin = await makeStaff();
    const { ownerAccountId } = await makeOwner();
    const { boatId } = await makeBoat({ ownerAccountId });
    const empty = await makeBoat({ ownerAccountId });
    const trip = await makeQuotedTrip(admin.actor, boatId);
    const now = new Date();

    await setOwnerPay(trip.tripBoatId, 70_000);
    expect(await saleMovesOwnerPay(db, boatId, now)).toBe(true);
    // Once the trip has started, a sale leaves it with the old owner.
    expect(await saleMovesOwnerPay(db, boatId, tripWindow(31).startsAt)).toBe(false);

    await setOwnerPay(trip.tripBoatId, 0);
    expect(await saleMovesOwnerPay(db, boatId, now)).toBe(false);
    await setOwnerPay(trip.tripBoatId, null);
    expect(await saleMovesOwnerPay(db, boatId, now)).toBe(false);
    expect(await saleMovesOwnerPay(db, empty.boatId, now)).toBe(false);

    // The boat page carries the yes or no (never an amount).
    await setOwnerPay(trip.tripBoatId, 70_000);
    request.user = sessionOf(admin.userId, ["admin"]);
    const extras = await getBoatPageExtras(boatId, MIAMI);
    expect(extras.saleMovesOwnerPay).toBe(true);
    expect((await getBoatPageExtras(empty.boatId, MIAMI)).saleMovesOwnerPay).toBe(false);
  });
});
