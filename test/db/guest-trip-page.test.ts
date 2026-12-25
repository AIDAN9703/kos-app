import { describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { boats, captainProfiles, customers, tripBoats, users } from "@/database/schema";
import { getMyTrip } from "@/features/trips/my-trips.data";
import { getGuestTripData, getTripEmailData } from "@/features/trips/queries/trip-views.reads";
import { reserveWithoutPayment } from "@/features/trips/use-cases/reserve-without-payment";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import {
  makeBoat,
  makeCaptain,
  makeGuest,
  makeQuotedTrip,
  makeStaff,
  tripRow,
  tripWindow,
} from "./setup";

const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("@/shared/lib/utils/auth-utils", () => ({
  assertSignedIn: async () => ({ id: session.userId }),
}));

/**
 * The guest's trip page read (getGuestTripData): the boat's facts for the
 * Your boat, Getting there and Before you go cards, and the captain as a
 * guest may see them: the first name, photo and years, never the phone or
 * the last name.
 */
describe("the guest's trip page read", () => {
  it("gives the boat's facts and only the captain's first name, photo and years", async () => {
    const staff = await makeStaff();
    const { boatId } = await makeBoat();
    await inTransaction((tx) =>
      tx
        .update(boats)
        .set({
          yearBuilt: 2022,
          locationLabel: "Miami Beach Marina",
          parkingInfo: "Garage on Alton Rd",
          fuelIncluded: true,
          rules: "No glass on deck.",
        })
        .where(eq(boats.id, boatId))
    );
    const { tripId, tripBoatId } = await makeQuotedTrip(staff.actor, boatId);
    const customerId = (await tripRow(tripId))!.customerId;

    const before = await getGuestTripData(db, tripId, customerId);
    expect(before?.boats[0]).toMatchObject({
      lengthFt: 40,
      capacity: 12,
      yearBuilt: 2022,
      locationLabel: "Miami Beach Marina",
      parkingInfo: "Garage on Alton Rd",
      fuelIncluded: true,
      rules: "No glass on deck.",
      captainFirstName: null,
      captainPhoto: null,
      captainYears: null,
    });

    const captain = await makeCaptain();
    await inTransaction(async (tx) => {
      await tx
        .update(users)
        .set({ firstName: "Aaron", lastName: "Zebedee", profileImage: "https://img.test/a.jpg" })
        .where(eq(users.id, captain.userId));
      await tx
        .update(captainProfiles)
        .set({ yearsExperience: 12 })
        .where(eq(captainProfiles.userId, captain.userId));
      await tx
        .update(tripBoats)
        .set({ captainUserId: captain.userId })
        .where(eq(tripBoats.id, tripBoatId));
    });

    const after = await getGuestTripData(db, tripId, customerId);
    expect(after?.boats[0]).toMatchObject({
      captainFirstName: "Aaron",
      captainPhoto: "https://img.test/a.jpg",
      captainYears: 12,
    });
    const said = JSON.stringify(after);
    expect(said).not.toContain("Zebedee");
    expect(said).not.toContain(captain.phone);

    // No first name: the first word of their name, and still no more of it.
    await inTransaction((tx) =>
      tx
        .update(users)
        .set({ firstName: null, name: "Ada Zebedee" })
        .where(eq(users.id, captain.userId))
    );
    const unnamed = await getGuestTripData(db, tripId, customerId);
    expect(unnamed?.boats[0]?.captainFirstName).toBe("Ada");
    expect(JSON.stringify(unnamed)).not.toContain("Zebedee");
  });

  it("is someone else's trip to anyone but its guest", async () => {
    const staff = await makeStaff();
    const { boatId } = await makeBoat();
    const { tripId } = await makeQuotedTrip(staff.actor, boatId);
    const other = await makeQuotedTrip(staff.actor, boatId, { window: tripWindow(40) });
    const otherCustomer = (await tripRow(other.tripId))!.customerId;
    expect(await getGuestTripData(db, tripId, otherCustomer)).toBeNull();
  });

  it("keeps boarding details and parking (a gate code) until the trip is booked", async () => {
    const staff = await makeStaff();
    const { boatId } = await makeBoat();
    await inTransaction((tx) =>
      tx
        .update(boats)
        .set({ dockInfo: "Slip 12, gate code 4417", parkingInfo: "Garage, level 2" })
        .where(eq(boats.id, boatId))
    );
    const { tripId } = await makeQuotedTrip(staff.actor, boatId, { window: tripWindow(41) });
    const guest = await makeGuest();
    session.userId = guest.userId;
    const customerId = (await tripRow(tripId))!.customerId;
    await inTransaction((tx) =>
      tx.update(customers).set({ userId: guest.userId }).where(eq(customers.id, customerId))
    );

    const said = async () =>
      JSON.stringify([await getMyTrip(tripId), await getTripEmailData(db, tripId)]);
    expect(await said()).not.toMatch(/4417|level 2/);

    await runUseCase(
      reserveWithoutPayment,
      { tripId, reason: "Paying cash on the day" },
      staff.actor
    );
    const booked = await said();
    expect(booked.match(/4417/g)).toHaveLength(2);
    expect(booked.match(/level 2/g)).toHaveLength(2);
  });
});
