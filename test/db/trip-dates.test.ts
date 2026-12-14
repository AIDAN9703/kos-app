import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { tripBoats, trips } from "@/database/schema";
import { firstStartSql, lastEndSql, sailsAtSql } from "@/features/trips/queries/trip-sql";
import { addTripBoat } from "@/features/trips/use-cases/add-trip-boat";
import { dropTripBoat } from "@/features/trips/use-cases/drop-trip-boat";
import { sailsAt, tripSpan } from "@/shared/domain/trip-dates";
import { runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  refigure,
  tripBoatsOf,
  tripWindow,
} from "./setup";

/**
 * A trip's dates live twice: in SQL (trip-sql.ts, for lists that sort or
 * filter on them) and in TypeScript (shared/domain/trip-dates, for the
 * rules). This pins the two together, over the same rows.
 */
describe("a trip's dates in SQL", () => {
  it("match tripSpan and sailsAt with two boats, one dropped, and every boat removed", async () => {
    const staff = await makeStaff(["admin", "superadmin"]);
    const { ownerAccountId } = await makeOwner();
    const later = tripWindow(31);
    const earlier = tripWindow(30);
    const trip = await makeQuotedTrip(staff.actor, (await makeBoat({ ownerAccountId })).boatId, {
      window: later,
    });
    await runUseCase(
      addTripBoat,
      {
        tripId: trip.tripId,
        boat: { boatId: (await makeBoat({ ownerAccountId })).boatId, ...earlier, guestCount: 6 },
      },
      staff.actor
    );

    /** The three fragments, checked against the pure functions over the trip's own rows. */
    const dates = async () => {
      const [fromSql] = await db
        .select({ firstStartAt: firstStartSql, lastEndAt: lastEndSql, sailsAt: sailsAtSql })
        .from(trips)
        .where(eq(trips.id, trip.tripId));
      const boats = await tripBoatsOf(trip.tripId);
      const span = tripSpan(boats);
      expect(fromSql).toEqual({
        firstStartAt: span?.firstStartAt ?? null,
        lastEndAt: span?.lastEndAt ?? null,
        sailsAt: sailsAt(boats),
      });
      return fromSql;
    };

    expect(await dates()).toEqual({
      firstStartAt: earlier.startsAt,
      lastEndAt: later.endsAt,
      sailsAt: earlier.startsAt,
    });

    const [added] = (await tripBoatsOf(trip.tripId)).filter((b) => b.id !== trip.tripBoatId);
    await runUseCase(
      dropTripBoat,
      { tripBoatId: added.id, reason: "Guest changed plans" },
      staff.actor
    );
    expect(await dates()).toEqual({
      firstStartAt: later.startsAt,
      lastEndAt: later.endsAt,
      sailsAt: later.startsAt,
    });

    // The app refuses to drop a trip's last boat; no constraint does.
    await db
      .update(tripBoats)
      .set({ removedAt: new Date(), removedReason: "Removed by hand" })
      .where(eq(tripBoats.id, trip.tripBoatId));
    await refigure(trip.tripId);
    expect(await dates()).toEqual({
      firstStartAt: null,
      lastEndAt: null,
      sailsAt: earlier.startsAt,
    });
  });
});
