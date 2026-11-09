import { describe, expect, it } from "vitest";
import type { AccountUser } from "@/features/profile/profile.types";
import type { MyTripCard } from "@/features/trips/my-trips.types";
import { toApiMe } from "./me-api";

const NOW = new Date("2026-11-01T12:00:00Z");

function account(patch: Partial<AccountUser> = {}): AccountUser {
  const row: AccountUser = {
    id: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    firstName: "Ana",
    lastName: "Reyes",
    email: "ana@example.com",
    emailVerified: true,
    phoneNumber: "+13055550100",
    phoneVerified: false,
    profileImage: null,
    bio: null,
    city: "Miami",
    createdAt: new Date("2026-09-14T15:00:00Z"),
    ...patch,
  };
  // What a careless read might add: none of it may reach the app.
  return { ...row, role: "admin", banned: false, banReason: "PRIVATE" } as AccountUser;
}

function trip(patch: Partial<MyTripCard> = {}): MyTripCard {
  return {
    tripId: "t1",
    tripRef: "KOS-1042",
    stage: "COMPLETED",
    boatName: "70ft Sunseeker",
    image: "https://img/boat.jpg",
    startsAt: new Date("2026-10-01T15:00:00Z"),
    endsAt: new Date("2026-10-01T19:00:00Z"),
    timezone: "America/New_York",
    totalCents: 400_000,
    balanceCents: 0,
    paymentStatus: "PAID",
    dueDate: null,
    boatId: "b1",
    guestCount: 10,
    pickupLocation: null,
    boatCount: 1,
    paidCents: 250_000,
    canPay: false,
    payNow: null,
    ...patch,
  } as MyTripCard;
}

describe("toApiMe", () => {
  it("returns exactly the profile's fields, never roles or the private ones", () => {
    const result = toApiMe(account(), [], NOW);
    expect(Object.keys(result).sort()).toEqual(
      [
        "id",
        "firstName",
        "lastName",
        "email",
        "emailVerified",
        "phone",
        "phoneVerified",
        "photo",
        "bio",
        "city",
        "memberSince",
        "points",
        "stats",
        "nextTrip",
        "completion",
      ].sort()
    );
    const json = JSON.stringify(result);
    for (const value of ["PRIVATE", "admin", "banned"]) expect(json).not.toContain(value);
  });

  it("counts KOS Points as /profile does: completed trips earn, booked ones are pending", () => {
    const result = toApiMe(
      account(),
      [
        trip({ tripId: "a", paidCents: 250_000 }),
        trip({
          tripId: "b",
          stage: "CONFIRMED",
          paidCents: 80_000,
          startsAt: new Date("2026-12-01T15:00:00Z"),
        }),
      ],
      NOW
    );
    expect(result.points).toEqual({
      balance: 2_500,
      pending: 800,
      creditAvailableCents: 10_000,
      pointsToNextCredit: 500,
      progressPercent: 50,
      perCredit: { points: 1_000, creditCents: 5_000 },
    });
    expect(result.stats).toEqual({
      tripsCompleted: 1,
      hoursOnWater: 4,
      guestsHosted: 10,
      boatsSailed: 1,
    });
  });

  it("shows the next booked trip, with its date as ISO", () => {
    const next = trip({
      tripId: "n",
      tripRef: "KOS-2001",
      stage: "RESERVED",
      startsAt: new Date("2026-11-20T14:00:00Z"),
      endsAt: new Date("2026-11-20T18:00:00Z"),
    });
    expect(toApiMe(account(), [trip(), next], NOW).nextTrip).toEqual({
      tripRef: "KOS-2001",
      boatName: "70ft Sunseeker",
      photo: "https://img/boat.jpg",
      startsAt: "2026-11-20T14:00:00.000Z",
      timezone: "America/New_York",
      guests: 10,
      stage: "RESERVED",
    });
    expect(toApiMe(account(), [trip()], NOW).nextTrip).toBeNull();
  });

  it("never offers a request or a quote as the next trip, though /profile leads with one", () => {
    const quoted = trip({
      tripId: "q",
      stage: "QUOTED",
      startsAt: new Date("2026-11-20T14:00:00Z"),
      endsAt: new Date("2026-11-20T18:00:00Z"),
    });
    const requested = trip({ tripId: "r", stage: "REQUESTED", startsAt: null, endsAt: null });
    expect(toApiMe(account(), [quoted, requested], NOW).nextTrip).toBeNull();
  });

  it("carries the profile checklist without the website's links", () => {
    const result = toApiMe(account({ bio: "Sunset person" }), [], NOW);
    expect(result.completion).toEqual([
      { key: "photo", label: "Add a profile photo", done: false },
      { key: "phone", label: "Add a phone number", done: true },
      { key: "city", label: "Add your home city", done: true },
      { key: "bio", label: "Tell the crew about you", done: true },
    ]);
    expect(result.memberSince).toBe("2026-09-14T15:00:00.000Z");
  });
});
