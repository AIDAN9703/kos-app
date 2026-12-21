import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { listBoatTripBoatsIn } from "@/features/boats/queries/boat-page.reads";
import { recordManualPayment } from "@/features/payments/use-cases/record-manual-payment";
import { cancelTrip } from "@/features/trips/use-cases/cancel-trip";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  DEPOSIT_CENTS,
  makeBoat,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  RATE,
  tripWindow,
  unique,
} from "./setup";

/**
 * Wave 3's boat page reads (PORTALS 9.8): the trip boats behind the header's
 * year figures (booked and cancelled places, never quotes or other boats),
 * and the door that turns them into the figures and the Trips block.
 */

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));

vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    assertCan: async (asked: Parameters<typeof rolesCan>[1]) => {
      if (!session.user) throw new Denied("Not authenticated", 401);
      if (!rolesCan(session.user.roles, asked)) throw new Denied();
      return session.user;
    },
    can: (user: SessionUser, asked: Parameters<typeof rolesCan>[1]) => rolesCan(user.roles, asked),
  };
});

const { getBoatPageExtras } = await import("@/features/boats/boat-page.data");

function user(id: string, roles: SessionUser["roles"]): SessionUser {
  return {
    id,
    email: `${id}@kos.test`,
    name: "Someone",
    firstName: null,
    lastName: null,
    profileImage: null,
    phoneNumber: null,
    phoneVerified: false,
    emailVerified: true,
    roles,
    isStaff: holdsAdminPortal(roles),
    isAdmin: roles.includes("admin"),
    isSuperAdmin: roles.includes("superadmin"),
    isBroker: roles.includes("broker"),
    isOwner: false,
    isCaptain: false,
    isCrew: false,
  };
}

const MIAMI = "America/New_York";
const DAY = 86_400_000;

/** A boat with a reserved trip, a cancelled one and a quote in the coming days, and another boat's trip. */
async function boatWithTrips() {
  const staff = await makeStaff();
  const { ownerAccountId } = await makeOwner();
  const { boatId } = await makeBoat({ ownerAccountId });
  const other = await makeBoat({ ownerAccountId });
  const reserved = await makeQuotedTrip(staff.actor, boatId, { window: tripWindow(3) });
  await runUseCase(
    reserveWithoutPayment,
    { tripId: reserved.tripId, reason: "Cash on the day" },
    staff.actor
  );
  // A deposit came in, then the weather cancelled it (a trip with nothing received is marked lost).
  const cancelled = await makeQuotedTrip(staff.actor, boatId, { window: tripWindow(4) });
  await runUseCase(
    recordManualPayment,
    {
      tripId: cancelled.tripId,
      amountCents: DEPOSIT_CENTS,
      method: "ZELLE",
      receivedAt: new Date(),
      reference: "zelle-ref",
      idempotencyKey: unique("zelle"),
    },
    staff.actor
  );
  await runUseCase(
    cancelTrip,
    { tripId: cancelled.tripId, reason: "WEATHER", notifyGuest: false, notifyOwners: false },
    staff.actor
  );
  const quoted = await makeQuotedTrip(staff.actor, boatId, { window: tripWindow(5) });
  const elsewhere = await makeQuotedTrip(staff.actor, other.boatId, { window: tripWindow(3) });
  await runUseCase(
    reserveWithoutPayment,
    { tripId: elsewhere.tripId, reason: "Cash on the day" },
    staff.actor
  );
  return { staff, boatId, reserved, cancelled, quoted };
}

describe("listBoatTripBoatsIn", () => {
  it("lists the boat's booked and cancelled places in the range, not quotes or other boats", async () => {
    const t = await boatWithTrips();
    const now = Date.now();
    const places = await listBoatTripBoatsIn(db, t.boatId, {
      from: new Date(now),
      to: new Date(now + 30 * DAY),
    });
    expect(places.map((p) => p.tripBoatId).sort()).toEqual(
      [t.reserved.tripBoatId, t.cancelled.tripBoatId].sort()
    );
    expect(places.find((p) => p.tripBoatId === t.reserved.tripBoatId)?.tripId).toBe(
      t.reserved.tripId
    );

    // The range is [from, to): a trip starting at `to` is out, one starting at `from` in.
    const reservedStart = tripWindow(3).startsAt;
    expect(
      (await listBoatTripBoatsIn(db, t.boatId, { from: new Date(now), to: reservedStart })).map(
        (p) => p.tripBoatId
      )
    ).not.toContain(t.reserved.tripBoatId);
    expect(
      (
        await listBoatTripBoatsIn(db, t.boatId, {
          from: reservedStart,
          to: new Date(reservedStart.getTime() + 1),
        })
      ).map((p) => p.tripBoatId)
    ).toEqual([t.reserved.tripBoatId]);
  });
});

describe("getBoatPageExtras", () => {
  it("gives admins the year's figures and the next open trips", async () => {
    const t = await boatWithTrips();
    session.user = user(t.staff.userId, ["admin"]);
    const extras = await getBoatPageExtras(t.boatId, MIAMI);
    // Trips within the next week stay in this calendar year except in late December.
    const sameYear =
      new Date(Date.now() + 5 * DAY).getUTCFullYear() === new Date().getUTCFullYear();
    if (sameYear) {
      expect(extras.year.trips).toBe(1);
      expect(extras.year.bookedCents).toBe(RATE.guestPriceCents);
    }
    expect(extras.nextTrips.map((r) => r.tripId)).toEqual([t.reserved.tripId, t.quoted.tripId]);
    expect(extras.nextTripsTotal).toBe(2);
  });

  it("is admins only: guests' names are on it", async () => {
    const t = await boatWithTrips();
    session.user = user(t.staff.userId, ["broker"]);
    await expect(getBoatPageExtras(t.boatId, MIAMI)).rejects.toBeInstanceOf(AccessDenied);
    session.user = user(t.staff.userId, ["admin"]);
    await expect(getBoatPageExtras("not-a-boat", MIAMI)).rejects.toMatchObject({ status: 404 });
  });
});
