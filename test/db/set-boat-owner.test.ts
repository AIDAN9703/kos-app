import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { boatRates, boats, ownerAccounts, tripBoats } from "@/database/schema";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import {
  setBoatOwner,
  type SetBoatOwnerInput,
} from "@/features/owner-accounts/use-cases/set-boat-owner";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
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
 * asked, Instant Book's too (B22): there's no setting to choose. Moving the
 * boat to another owner moves who is asked and paid for its trips, so it
 * needs owner:move-boats (BUSINESS-RULES 13.10), which admins and super
 * admins hold, so nothing changes for them: a sale or a correction, with or
 * without owner pay on its trips. Staff without it (Operations; here the
 * statement is withheld from an admin, in the use case's own check) move no
 * boat, and nothing is saved.
 */

const checks = vi.hoisted(() => ({
  /** Statements the actor is treated as not holding, in the use cases' requireActorCan. */
  withheld: {} as Record<string, string[]>,
}));

vi.mock("@/shared/lib/auth/actor", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/shared/lib/auth/actor")>();
  const { AccessDenied: Denied } = await import("@/shared/lib/errors");
  return {
    ...real,
    requireActorCan: (...args: Parameters<typeof real.requireActorCan>) => {
      const [, asked, message] = args;
      const withheld = Object.entries(asked).some(([key, actions]) =>
        (actions as string[]).some((a) => checks.withheld[key]?.includes(a))
      );
      if (withheld) throw new Denied(message, 403);
      real.requireActorCan(...args);
    },
  };
});

let staff: StaffActor;
beforeAll(async () => {
  ({ actor: staff } = await makeStaff());
});
beforeEach(() => {
  checks.withheld = {};
});

/** Sets (or clears) a trip boat's owner pay, as a decision staff made. */
async function setTripBoatOwnerPay(tripBoatId: string, ownerPayCents: number | null) {
  await inTransaction((tx) =>
    tx
      .update(tripBoats)
      .set({ ownerPayCents, ownerPaySetAt: ownerPayCents === null ? null : new Date() })
      .where(eq(tripBoats.id, tripBoatId))
  );
}

async function deniedWith(work: Promise<unknown>, message: string): Promise<void> {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(AccessDenied);
  expect((error as AccessDenied).message).toBe(message);
}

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

function input(
  over: Partial<SetBoatOwnerInput> & Pick<SetBoatOwnerInput, "boatId">
): SetBoatOwnerInput {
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
    const [owner] = await db
      .select()
      .from(ownerAccounts)
      .where(eq(ownerAccounts.id, out.ownerAccountId));
    expect(owner).toMatchObject({ name, kind: "BUSINESS", payoutMethod: "ZELLE", isHouse: false });
    expect(await boatRow(boat.boatId)).toEqual({
      ownerAccountId: out.ownerAccountId,
      instantBook: false,
    });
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
      runUseCase(
        setBoatOwner,
        input({ boatId: boat.boatId, ownerAccountId: to, mode: null }),
        staff
      )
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
      input({
        boatId: boat.boatId,
        ownerAccountId,
        mode: null,
        nets: [{ rateId: rate.id, ownerNetCents: 75_000 }],
      }),
      staff
    );
    expect(out.movedTripBoatIds).toEqual([]);
    expect(await boatRow(boat.boatId)).toEqual({ ownerAccountId, instantBook: false });
    expect((await ratesOf(boat.boatId))[0].ownerNetCents).toBe(75_000);
  });
});

describe("moving a boat to another owner (owner:move-boats, BUSINESS-RULES 13.10)", () => {
  const CORRECTION_REFUSED =
    "Only an admin can move a boat filed under the wrong owner: its past trips and their pay move too.";
  const SALE_REFUSED =
    "Only an admin can move a boat to another owner: who is asked and paid for its trips moves with it.";

  it("lets an admin make a correction, as today", async () => {
    const boat = await makeBoat();
    const out = await runUseCase(
      setBoatOwner,
      input({
        boatId: boat.boatId,
        newOwner: {
          name: `Owner ${unique("admin-correction")}`,
          kind: "INDIVIDUAL",
          contactEmail: null,
          contactPhone: null,
          zelleContact: null,
        },
        mode: "correction",
      }),
      staff
    );
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(out.ownerAccountId);
  });

  it("refuses a correction to staff without owner:move-boats, and saves nothing", async () => {
    checks.withheld = { owner: ["move-boats"] };
    const boat = await makeBoat();
    const name = `Owner ${unique("refused-owner")}`;
    await deniedWith(
      runUseCase(
        setBoatOwner,
        input({
          boatId: boat.boatId,
          newOwner: {
            name,
            kind: "INDIVIDUAL",
            contactEmail: null,
            contactPhone: null,
            zelleContact: null,
          },
          mode: "correction",
        }),
        staff
      ),
      CORRECTION_REFUSED
    );
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(await houseOwnerAccountId());
    // The new owner went with the rest of the transaction.
    expect(await db.select().from(ownerAccounts).where(eq(ownerAccounts.name, name))).toEqual([]);
  });

  it("refuses a sale without owner:move-boats even when its trips have no owner pay; an admin may", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const { ownerAccountId: to } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId: from });
    const trip = await makeQuotedTrip(staff, boat.boatId);
    await setTripBoatOwnerPay(trip.tripBoatId, null);
    const sale = input({ boatId: boat.boatId, ownerAccountId: to, mode: "sale" });

    checks.withheld = { owner: ["move-boats"] };
    await deniedWith(runUseCase(setBoatOwner, sale, staff), SALE_REFUSED);
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(from);
    expect((await tripBoatsOf(trip.tripId))[0].ownerAccountId).toBe(from);

    checks.withheld = {};
    const out = await runUseCase(setBoatOwner, sale, staff);
    expect(out.movedTripBoatIds).toEqual([trip.tripBoatId]);
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(to);
  });

  it("refuses a sale that moves a trip with owner pay without owner:move-boats; an admin may", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const { ownerAccountId: to } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId: from });
    const trip = await makeQuotedTrip(staff, boat.boatId);
    await setTripBoatOwnerPay(trip.tripBoatId, 70_000);
    const sale = input({ boatId: boat.boatId, ownerAccountId: to, mode: "sale" });

    checks.withheld = { owner: ["move-boats"] };
    await deniedWith(runUseCase(setBoatOwner, sale, staff), SALE_REFUSED);
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(from);
    expect((await tripBoatsOf(trip.tripId))[0].ownerAccountId).toBe(from);

    checks.withheld = {};
    const out = await runUseCase(setBoatOwner, sale, staff);
    expect(out.movedTripBoatIds).toEqual([trip.tripBoatId]);
    expect((await tripBoatsOf(trip.tripId))[0].ownerAccountId).toBe(to);
  });

  it("refuses a sale to a new owner without owner:move-boats, and makes no owner", async () => {
    const { ownerAccountId: from } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId: from });
    const name = `Owner ${unique("refused-sale")}`;
    checks.withheld = { owner: ["move-boats"] };
    await deniedWith(
      runUseCase(
        setBoatOwner,
        input({
          boatId: boat.boatId,
          newOwner: {
            name,
            kind: "INDIVIDUAL",
            contactEmail: null,
            contactPhone: null,
            zelleContact: null,
          },
          mode: "sale",
        }),
        staff
      ),
      SALE_REFUSED
    );
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(from);
    expect(await db.select().from(ownerAccounts).where(eq(ownerAccounts.name, name))).toEqual([]);
  });

  it("still lets staff without owner:move-boats save Set owner when the owner stays", async () => {
    const { ownerAccountId } = await makeOwner();
    const boat = await makeBoat({ ownerAccountId });
    checks.withheld = { owner: ["move-boats"] };
    const out = await runUseCase(
      setBoatOwner,
      input({ boatId: boat.boatId, ownerAccountId, mode: null }),
      staff
    );
    expect(out.movedTripBoatIds).toEqual([]);
    expect((await boatRow(boat.boatId)).ownerAccountId).toBe(ownerAccountId);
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
