import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { boatRates, boats } from "@/database/schema";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied } from "@/shared/lib/errors";
import { makeBoat, makeOwner, RATE, sessionOf, TOTAL_CENTS } from "./setup";

/** What Marketing gets to know of the fleet: what a boat's own page says, and never what KOS pays. */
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

const { getBoatsForMarketing } = await import("@/features/boats/boat.data");
const { getFleetPhotos } = await import("@/features/marketing/studio.data");

const ID = "00000000-0000-4000-8000-000000000001";
const find = async (id: string) => (await getBoatsForMarketing()).find((b) => b.id === id);

describe("getBoatsForMarketing", () => {
  it("is Marketing's, and refuses anyone without marketing:send", async () => {
    session.user = null;
    await expect(getBoatsForMarketing()).rejects.toMatchObject({ status: 401 });
    for (const role of ["finance", "ops", "broker"] as const) {
      session.user = sessionOf(ID, [role]);
      await expect(getBoatsForMarketing()).rejects.toThrow(AccessDenied);
      await expect(getFleetPhotos()).rejects.toThrow(AccessDenied);
    }
  });

  it("gives the page's own facts and price, and nothing of the owner's", async () => {
    session.user = sessionOf(ID, ["marketing"]);
    const { ownerAccountId } = await makeOwner();
    const { boatId, name } = await makeBoat({ ownerAccountId });
    // A longer rate that costs more: the "from" price stays the cheapest one's.
    await db.insert(boatRates).values({
      ...RATE,
      boatId,
      quantity: 8,
      guestPriceCents: RATE.guestPriceCents * 2,
    });
    const boat = await find(boatId);
    expect(boat).toMatchObject({
      name,
      category: "YACHT",
      lengthFt: 40,
      capacity: 12,
      regionId: "miami",
      from: { cents: TOTAL_CENTS, lasts: "4 hours" },
      gallery: [],
    });
    expect(Object.keys(boat!).sort()).toEqual(
      [
        "capacity",
        "category",
        "description",
        "features",
        "from",
        "gallery",
        "id",
        "imageUrl",
        "lengthFt",
        "listedAt",
        "location",
        "make",
        "model",
        "name",
        "regionId",
      ].sort()
    );
    expect(JSON.stringify(boat)).not.toContain(String(RATE.ownerNetCents));

    await db
      .update(boats)
      .set({
        displayTitle: "The Marlin",
        mainImage: "https://example.com/1.jpg",
        galleryImages: ["https://example.com/2.jpg", "https://example.com/1.jpg"],
      })
      .where(eq(boats.id, boatId));
    expect(await find(boatId)).toMatchObject({ name: "The Marlin" });
    expect((await getFleetPhotos()).find((b) => b.boatId === boatId)).toEqual({
      boatId,
      name: "The Marlin",
      photos: ["https://example.com/1.jpg", "https://example.com/2.jpg"],
    });
  });

  it("has no price without a rate, and no boat that isn't listed", async () => {
    session.user = sessionOf(ID, ["marketing"]);
    const { boatId } = await makeBoat();
    await db.update(boatRates).set({ isActive: false }).where(eq(boatRates.boatId, boatId));
    expect((await find(boatId))?.from).toBeNull();
    await db.update(boats).set({ active: false }).where(eq(boats.id, boatId));
    expect(await find(boatId)).toBeUndefined();
  });
});
