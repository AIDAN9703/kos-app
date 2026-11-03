import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { boats, inquiries, regions } from "@/database/schema";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import { submitInquiry } from "@/features/inquiries/use-cases/submit-inquiry";
import { setRegionActive } from "@/features/settings/use-cases/set-region-active";
import { assertRegionTakesNew } from "@/features/settings/use-cases/region-guard";
import { createTrip } from "@/features/trips/use-cases/create-trip";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { InvalidFields, RuleError } from "@/shared/lib/errors";
import { inTransaction, runUseCase } from "@/shared/lib/use-case";
import { houseOwnerAccountId, makeBoat, makeStaff, tripWindow, unique } from "./setup";

/**
 * Settings > Regions: a switched-off region refuses new trips, leads and
 * boats, server-side (wave 5). Records already there are untouched. Greece
 * holds no boats on `redesign`, so the test turns it off on the throwaway
 * branch, and back on at the end.
 */

const OFF = "greece" as const;
let staff: StaffActor;
let hiddenBoatId: string;

async function regionIsActive(): Promise<boolean> {
  const [row] = await db.select({ isActive: regions.isActive }).from(regions).where(eq(regions.id, OFF));
  return row.isActive;
}

beforeAll(async () => {
  ({ actor: staff } = await makeStaff(["admin", "superadmin"]));
  const ownerAccountId = await houseOwnerAccountId();
  // A hidden boat already in Greece: it stays there when the region goes off.
  hiddenBoatId = await inTransaction(async (tx) => {
    const [boat] = await tx
      .insert(boats)
      .values({
        name: `Test boat ${unique("greece")}`,
        category: "YACHT",
        capacity: 12,
        lengthFt: 40,
        features: [],
        ownerAccountId,
        regionId: OFF,
        active: false,
        ownerApproval: "PRE_APPROVED",
      })
      .returning({ id: boats.id });
    return boat.id;
  });
  await runUseCase(setRegionActive, { regionId: OFF, active: false }, staff);
  expect(await regionIsActive()).toBe(false);
});

afterAll(async () => {
  await runUseCase(setRegionActive, { regionId: OFF, active: true }, staff);
});

describe("a switched-off region", () => {
  it("refuses a new lead there, and still takes one elsewhere", async () => {
    const lead = (regionId: "greece" | "miami") =>
      runUseCase(
        submitInquiry,
        {
          contact: { name: "Region Guest", email: `${unique("lead")}@guests.test`, source: "staff" },
          channel: "PHONE",
          regionId,
          alreadyReplied: true,
        },
        staff
      );
    const refused = lead(OFF);
    await expect(refused).rejects.toBeInstanceOf(InvalidFields);
    await expect(refused).rejects.toMatchObject({
      fieldErrors: {
        regionId: ["KOS isn't taking new leads in Greece right now. Turn it on in Settings > Regions first."],
      },
    });
    const { inquiryId } = await lead("miami");
    const [row] = await db.select({ regionId: inquiries.regionId }).from(inquiries).where(eq(inquiries.id, inquiryId));
    expect(row.regionId).toBe("miami");
  });

  it("refuses a new trip on a boat there", async () => {
    const run = runUseCase(
      createTrip,
      {
        customer: { name: "Region Guest", email: `${unique("trip")}@guests.test`, source: "staff" },
        boats: [{ boatId: hiddenBoatId, ...tripWindow(30), guestCount: 4 }],
        channel: "PHONE",
        send: { email: false, sms: false },
        ownerOk: { via: "PHONE" },
      },
      staff
    );
    await expect(run).rejects.toBeInstanceOf(RuleError);
    await expect(run).rejects.toMatchObject({ violations: [expect.objectContaining({ code: "REGION_OFF" })] });
  });

  it("refuses a boat moving in, or going live there, and leaves the boat already there alone", async () => {
    const { boatId } = await makeBoat();
    await expect(
      runUseCase(updateBoatBookingSettings, { boatId, patch: { regionId: OFF } }, staff)
    ).rejects.toBeInstanceOf(InvalidFields);
    const [moved] = await db.select({ regionId: boats.regionId }).from(boats).where(eq(boats.id, boatId));
    expect(moved.regionId).toBe("miami");

    await expect(
      runUseCase(updateBoatBookingSettings, { boatId: hiddenBoatId, patch: { active: true } }, staff)
    ).rejects.toThrow("KOS isn't taking new boats in Greece right now.");

    // Its other settings still save, and it keeps its region.
    await runUseCase(updateBoatBookingSettings, { boatId: hiddenBoatId, patch: { markupPercent: 12 } }, staff);
    const [kept] = await db
      .select({ regionId: boats.regionId, markupPercent: boats.markupPercent, active: boats.active })
      .from(boats)
      .where(eq(boats.id, hiddenBoatId));
    expect(kept).toEqual({ regionId: OFF, markupPercent: 12, active: false });
  });

  it("refuses a new boat there (the New boat sheet's and the listing's check)", async () => {
    await expect(assertRegionTakesNew(db, OFF, "boats", "public")).rejects.toThrow(
      "KOS isn't taking new boats in Greece right now."
    );
    await expect(assertRegionTakesNew(db, "miami", "boats", "staff")).resolves.toBeUndefined();
    await expect(assertRegionTakesNew(db, null, "boats", "staff")).resolves.toBeUndefined();
  });

  it("takes new records again once it's back on", async () => {
    await runUseCase(setRegionActive, { regionId: OFF, active: true }, staff);
    try {
      await expect(assertRegionTakesNew(db, OFF, "leads", "staff")).resolves.toBeUndefined();
    } finally {
      await runUseCase(setRegionActive, { regionId: OFF, active: false }, staff);
    }
  });
});
