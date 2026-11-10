import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { boatRates, boats, ownerAccounts } from "@/database/schema";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import { setBoatOwner, type SetBoatOwnerInput } from "@/features/owner-accounts/use-cases/set-boat-owner";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import {
  houseOwnerAccountId,
  makeBoat,
  makeOwner,
  makeQuotedTrip,
  makeStaff,
  RATE,
  tripBoatsOf,
  unique,
} from "./setup";

/**
 * The Set owner sheet's save (PORTALS 9.8, 7.1): the owner made or picked,
 * the boat moved, and the nets, in one transaction. Every boat's owner is
 * asked, Instant Book's too (B22): there's no setting to choose.
 */

let staff: StaffActor;
beforeAll(async () => {
  ({ actor: staff } = await makeStaff());
});

async function boatRow(boatId: string) {
  const [row] = await db
    .select({ ownerAccountId: boats.ownerAccountId, instantBook: boats.instantBook })
    .from(boats)
    .where(eq(boats.id, boatId));
  return row;
}

async function ratesOf(boatId: string) {
  return db
    .select({
      id: boatRates.id,
      ownerNetCents: boatRates.ownerNetCents,
      guestPriceCents: boatRates.guestPriceCents,
    })
    .from(boatRates)
    .where(eq(boatRates.boatId, boatId));
}

function input(over: Partial<SetBoatOwnerInput> & Pick<SetBoatOwnerInput, "boatId">): SetBoatOwnerInput {
  return {
    ownerAccountId: null,
    newOwner: null,
    mode: "correction",
    nets: [],
    ...over,
  };
}

async function fieldErrorsOf(work: Promise<unknown>): Promise<Record<string, string[]>> {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(InvalidFields);
  return (error as InvalidFields).fieldErrors;
}

describe("setBoatOwner", () => {
  it("moves a KOS fleet boat to a new owner with its trips, asks, and sets the nets", async () => {
    const boat = await makeBoat();
    const trip = await makeQuotedTrip(staff, boat.boatId);
    const [rate] = await ratesOf(boat.boatId);
    expect(rate.ownerNetCents).toBeNull();

    const name = `Owner ${unique("new-owner")}`;
    const out = await runUseCase(
      setBoatOwner,
      input({
        boatId: boat.boatId,
        newOwner: {
          name,
          kind: "BUSINESS",
          contactEmail: "owner@owners.test",
          contactPhone: null,
          zelleContact: "owner@owners.test",
        },
        nets: [{ rateId: rate.id, ownerNetCents: 86_500 }],
      }),
      staff
    );

    expect(out.created).toBe(true);
    const [owner] = await db.select().from(ownerAccounts).where(eq(ownerAccounts.id, out.ownerAccountId));
    expect(owner).toMatchObject({ name, kind: "BUSINESS", payoutMethod: "ZELLE", isHouse: false });
    expect(await boatRow(boat.boatId)).toEqual({ ownerAccountId: out.ownerAccountId, instantBook: false });
    // A correction moves every trip on the boat.
    expect(out.movedTripBoatIds).toEqual([trip.tripBoatId]);
    expect((await tripBoatsOf(trip.tripId))[0].ownerAccountId).toBe(out.ownerAccountId);
    // The net is set; the guest price KOS set by hand stays.
    expect(await ratesOf(boat.boatId)).toEqual([
      { id: rate.id, ownerNetCents: 86_500, guestPriceCents: RATE.guestPriceCents },
    ]);
  });

  it("moves an Instant Book boat to an owner with nothing more to choose (B22)", async () => {
    const boat = await makeBoat({ instantBook: true });
    const { ownerAccountId } = await makeOwner();
    await runUseCase(setBoatOwner, input({ boatId: boat.boatId, ownerAccountId }), staff);
    expect(await boatRow(boat.boatId)).toEqual({ ownerAccountId, instantBook: true });
  });

  it("asks why when the boat changes owner", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const { ownerAccountId: to } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId: from });
    const errors = await fieldErrorsOf(
      runUseCase(setBoatOwner, input({ boatId: boat.boatId, ownerAccountId: to, mode: null }), staff)
    );
    expect(errors.mode).toBeDefined();
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(from);
  });

  it("moves a boat to KOS fleet and leaves its nets", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId: from });
    const [rate] = await ratesOf(boat.boatId);
    const house = await houseOwnerAccountId();
    await runUseCase(
      setBoatOwner,
      input({
        boatId: boat.boatId,
        ownerAccountId: house,
        nets: [{ rateId: rate.id, ownerNetCents: 1_000 }],
      }),
      staff
    );
    expect(await boatRow(boat.boatId)).toEqual({ ownerAccountId: house, instantBook: false });
    expect((await ratesOf(boat.boatId))[0].ownerNetCents).toBe(RATE.ownerNetCents);
  });

  it("sets only the nets when the owner stays", async () => {
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    const [rate] = await ratesOf(boat.boatId);
    const out = await runUseCase(
      setBoatOwner,
      input({ boatId: boat.boatId, ownerAccountId, mode: null, nets: [{ rateId: rate.id, ownerNetCents: 75_000 }] }),
      staff
    );
    expect(out.movedTripBoatIds).toEqual([]);
    expect(await boatRow(boat.boatId)).toEqual({ ownerAccountId, instantBook: false });
    expect((await ratesOf(boat.boatId))[0].ownerNetCents).toBe(75_000);
  });
});

describe("Instant Book just means pay now (B22)", () => {
  it("turns on for an owner's boat; the owner is still asked after payment", async () => {
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    await runUseCase(
      updateBoatBookingSettings,
      { boatId: boat.boatId, patch: { instantBook: true } },
      staff
    );
    expect(await boatRow(boat.boatId)).toEqual({ ownerAccountId, instantBook: true });
  });
});
