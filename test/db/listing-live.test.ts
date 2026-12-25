import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { boats, ownerAccountMembers } from "@/database/schema";
import { putBoatsLive } from "@/features/boats/boat-rates.data";
import { getHiddenBy } from "@/features/boats/queries/boat-visibility.reads";
import { updateBoatBookingSettings } from "@/features/boats/use-cases/update-boat-booking-settings";
import { setMyListingLive } from "@/features/owner-listing/listing.data";
import type { StaffActor } from "@/shared/lib/auth/actor";
import type { Role } from "@/shared/lib/auth/permissions";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { runUseCase } from "@/shared/lib/use-case";
import { makeBoat, makeGuest, makeOwner, makeStaff, sessionOf } from "./setup";

/**
 * A self-listed boat comes off the site two ways: its owner hides it from the portal, or the KOS
 * team does from the boat's page. Each side only undoes its own: the owner can't put back a boat
 * the team took off, and the Boats list's Put live leaves one its owner took off to its page.
 */

const request = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock("@/shared/lib/utils/auth-utils", async () => {
  const { rolesCan } = await import("@/shared/lib/auth/permissions");
  return {
    assertCan: async () => request.user,
    assertSignedIn: async () => request.user,
    can: (user: { roles: Role[] }, asked: Parameters<typeof rolesCan>[1]) =>
      rolesCan(user.roles, asked),
  };
});

let staff: StaffActor;
let team: SessionUser;
let owner: SessionUser;

beforeAll(async () => {
  const made = await makeStaff();
  staff = made.actor;
  team = sessionOf(made.userId, ["admin"]);
  owner = sessionOf((await makeGuest()).userId, []);
});

/** An owner's own listing that KOS turned on, live. */
async function liveListing() {
  const { ownerAccountId } = await makeOwner();
  await db.insert(ownerAccountMembers).values({ ownerAccountId, userId: owner.id, role: "OWNER" });
  const { boatId } = await makeBoat({ ownerAccountId });
  await db
    .update(boats)
    .set({ managedBy: "OWNER", listingStatus: "APPROVED", locationLabel: "Test Marina" })
    .where(eq(boats.id, boatId));
  return boatId;
}

const isLive = async (boatId: string) =>
  (await db.select({ active: boats.active }).from(boats).where(eq(boats.id, boatId)))[0].active;
const hiddenBy = async (boatId: string) => (await getHiddenBy(db, [boatId])).get(boatId);
const teamSets = (boatId: string, active: boolean) =>
  runUseCase(updateBoatBookingSettings, { boatId, patch: { active } }, staff);

describe("who took a boat off the site", () => {
  it("the owner: Put live names it, and the owner can put it back", async () => {
    const boatId = await liveListing();
    request.user = owner;
    await setMyListingLive(boatId, false);
    expect(await isLive(boatId)).toBe(false);
    expect(await hiddenBy(boatId)).toBe("OWNER");

    request.user = team;
    const result = await putBoatsLive({ boatIds: [boatId] });
    expect(result.changed).toBe(0);
    expect(result.failed[0].error).toContain("Its owner took it off the site");
    expect(await isLive(boatId)).toBe(false);

    request.user = owner;
    await setMyListingLive(boatId, true);
    expect(await isLive(boatId)).toBe(true);
    expect(await hiddenBy(boatId)).toBeUndefined();
  });

  it("the team: the owner can't put it back, and the team can", async () => {
    const boatId = await liveListing();
    await teamSets(boatId, false);
    expect(await hiddenBy(boatId)).toBe("TEAM");

    request.user = owner;
    await expect(setMyListingLive(boatId, true)).rejects.toThrow(
      "The KOS team took this boat off the site"
    );
    expect(await isLive(boatId)).toBe(false);

    request.user = team;
    expect(await putBoatsLive({ boatIds: [boatId] })).toEqual({ changed: 1, failed: [] });
    expect(await isLive(boatId)).toBe(true);
  });

  it("hidden with no word of it since the team put it live: the owner's old switch", async () => {
    const boatId = await liveListing();
    await teamSets(boatId, false);
    await teamSets(boatId, true);
    await db.update(boats).set({ active: false }).where(eq(boats.id, boatId));
    expect(await hiddenBy(boatId)).toBe("OWNER");
  });

  it("nothing on record: a self-listed boat is left to its page, and one KOS runs goes live", async () => {
    const listed = await liveListing();
    const kos = (await makeBoat()).boatId;
    await db
      .update(boats)
      .set({ active: false, locationLabel: "Test Marina" })
      .where(inArray(boats.id, [listed, kos]));
    expect(await hiddenBy(listed)).toBe("UNKNOWN");
    expect(await hiddenBy(kos)).toBeUndefined();

    request.user = team;
    const result = await putBoatsLive({ boatIds: [listed, kos] });
    expect(result.changed).toBe(1);
    expect(result.failed).toMatchObject([{ boatId: listed }]);
    expect(result.failed[0].error).toContain("Its owner may have taken it off the site");
  });
});
