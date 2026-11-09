import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/database/client";
import { boats, captainProfiles, tripBoats, users } from "@/database/schema";
import { getGuestTripData } from "@/features/trips/queries/trip-views.reads";
import { inTransaction } from "@/shared/lib/use-case";
import { makeBoat, makeCaptain, makeQuotedTrip, makeStaff, tripRow, tripWindow } from "./setup";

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
});
