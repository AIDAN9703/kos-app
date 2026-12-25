import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/database/client";
import { boats, regions } from "@/database/schema";
import {
  countBoatsWithoutRegion,
  getRegionTimezone,
  listRegionChoices,
  listRegions,
} from "@/features/settings/queries/regions.reads";
import { assertRegionTakesNew } from "@/features/settings/use-cases/region-guard";
import { saveRegion } from "@/features/settings/use-cases/save-region";
import { setRegionActive } from "@/features/settings/use-cases/set-region-active";
import type { StaffActor } from "@/shared/lib/auth/actor";
import { InvalidFields } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeStaff, unique } from "./setup";

/** Settings > Regions: staff add and edit the places KOS charters (0114: a region is a row). */

let staff: StaffActor;
const made: string[] = [];
const name = unique("Test Coast");

beforeAll(async () => {
  ({ actor: staff } = await makeStaff(["admin", "superadmin"]));
});

afterAll(async () => {
  for (const id of made) {
    await db.update(boats).set({ regionId: "miami" }).where(eq(boats.regionId, id));
    await db.delete(regions).where(eq(regions.id, id));
  }
});

const row = async (id: string) => (await listRegions(db)).find((r) => r.id === id);

describe("a new region", () => {
  it("is added last, on, and every picker can offer it", async () => {
    const { regionId } = await runUseCase(
      saveRegion,
      { regionId: null, name, timezone: "America/Nassau", seasonFrom: 11, seasonTo: 4 },
      staff
    );
    made.push(regionId);
    expect(await row(regionId)).toMatchObject({
      name,
      timezone: "America/Nassau",
      isActive: true,
      seasonFrom: 11,
      seasonTo: 4,
      boatCount: 0,
      liveBoatCount: 0,
      tripCount: 0,
    });
    expect((await listRegionChoices(db)).at(-1)?.id).toBe(regionId);
    expect(await getRegionTimezone(db, regionId)).toBe("America/Nassau");
    await expect(assertRegionTakesNew(db, regionId, "boats", "staff")).resolves.toBeUndefined();
  });

  it("can't take a name another region has, whatever the capitals", async () => {
    await expect(
      runUseCase(
        saveRegion,
        {
          regionId: null,
          name: "MIAMI",
          timezone: "America/New_York",
          seasonFrom: null,
          seasonTo: null,
        },
        staff
      )
    ).rejects.toMatchObject({ fieldErrors: { name: ["There's already a region by that name."] } });
  });

  it("keeps its id when it's renamed, and its time zone once it has a boat", async () => {
    const [id] = made;
    const change = { regionId: id, name: `${name} North`, seasonFrom: null, seasonTo: null };
    await runUseCase(saveRegion, { ...change, timezone: "America/Santo_Domingo" }, staff);
    expect(await row(id)).toMatchObject({
      name: `${name} North`,
      timezone: "America/Santo_Domingo",
    });

    const { boatId } = await makeBoat();
    await db.update(boats).set({ regionId: id }).where(eq(boats.id, boatId));
    expect(await row(id)).toMatchObject({ boatCount: 1, liveBoatCount: 1 });
    await expect(
      runUseCase(saveRegion, { ...change, timezone: "America/Nassau" }, staff)
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      runUseCase(setRegionActive, { regionId: id, active: false }, staff)
    ).rejects.toThrow("has 1 live boat");
  });
});

describe("a region that isn't there", () => {
  it("takes nothing new", async () => {
    for (const what of ["boats", "leads", "trips"] as const) {
      await expect(assertRegionTakesNew(db, "atlantis", what, "staff")).rejects.toThrow(
        "There's no region by that name."
      );
    }
    expect(await getRegionTimezone(db, "atlantis")).toBeNull();
  });
});

describe("boats without a region", () => {
  it("are counted for the Regions page", async () => {
    const before = await countBoatsWithoutRegion(db);
    const { boatId } = await makeBoat();
    await db.update(boats).set({ regionId: null, active: false }).where(eq(boats.id, boatId));
    expect(await countBoatsWithoutRegion(db)).toBe(before + 1);
  });
});
