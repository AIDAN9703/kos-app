import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/database/client";
import { boatExternalCalendars, boats, events } from "@/database/schema";
import { addExternalCalendar } from "@/features/availability/use-cases/add-external-calendar";
import { removeExternalCalendar } from "@/features/availability/use-cases/remove-external-calendar";
import { setExternalCalendarEnabled } from "@/features/availability/use-cases/set-external-calendar-enabled";
import { ownerSetApproval } from "@/features/boats/use-cases/owner-set-approval";
import { ownerUpdateListing } from "@/features/boats/use-cases/owner-update-listing";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import type { OwnerActor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { houseOwnerAccountId, makeBoat, makeGuest, makeOwner } from "./setup";

// The first sync after Connect a calendar would fetch the feed: the network is off here.
vi.mock("@/features/availability/ical", async (load) => ({
  ...(await load<typeof import("@/features/availability/ical")>()),
  fetchCalendarEvents: async () => [],
}));

/**
 * The owner portal's own writes (PORTALS 4.2): the Listing tab (live at once,
 * logged on the boat's timeline, no review queue), "Ask me before each
 * booking" on Rates and rules, and Connect a calendar moved to owners.
 */

async function ownerOf(ownerAccountId: string, role: "OWNER" | "MANAGER" = "OWNER"): Promise<OwnerActor> {
  const person = await makeGuest();
  return { kind: "OWNER", userId: person.userId, ownerAccountId, role };
}

async function boatRow(boatId: string) {
  const [row] = await db.select().from(boats).where(eq(boats.id, boatId));
  return row;
}

async function boatEvents(boatId: string, type: string) {
  return db
    .select()
    .from(events)
    .where(and(eq(events.boatId, boatId), eq(events.type, type)));
}

let owner: { ownerAccountId: string };
let stranger: OwnerActor;
beforeAll(async () => {
  owner = await makeOwner();
  stranger = await ownerOf((await makeOwner()).ownerAccountId);
});

describe("ownerUpdateListing: the Listing tab", () => {
  it("saves photos, details and the policy live, and logs it for the team", async () => {
    const { boatId } = await makeBoat({ ownerAccountId: owner.ownerAccountId });
    // A manager edits the listing too (4.3).
    const manager = await ownerOf(owner.ownerAccountId, "MANAGER");
    const ends = new Date("2027-03-31T23:59:59Z");
    const result = await runUseCase(
      ownerUpdateListing,
      {
        boatId,
        patch: {
          description: "A 55-footer with a flybridge.",
          features: ["Flybridge", "Swim platform"],
          mainImage: "https://ik.imagekit.io/kos/boats/a.jpg",
          galleryImages: ["https://ik.imagekit.io/kos/boats/b.jpg"],
          insuranceDocumentUrl: "https://ik.imagekit.io/kos/boats/policy.pdf",
          insuranceExpiry: ends,
        },
      },
      manager
    );
    expect(result).toEqual({ changed: true });
    const row = await boatRow(boatId);
    expect(row).toMatchObject({
      description: "A 55-footer with a flybridge.",
      features: ["Flybridge", "Swim platform"],
      mainImage: "https://ik.imagekit.io/kos/boats/a.jpg",
      galleryImages: ["https://ik.imagekit.io/kos/boats/b.jpg"],
      insuranceDocumentUrl: "https://ik.imagekit.io/kos/boats/policy.pdf",
      insuranceExpiry: ends,
    });
    const [event] = await boatEvents(boatId, EVENT_TYPES.BOAT_OWNER_LISTING_CHANGED);
    expect(event.summary).toMatch(/^The owner changed the description, features, photos, insurance policy, insurance end date on /);
    expect(event.actorKind).toBe("OWNER");

    // The same again changes nothing and logs nothing.
    expect(
      await runUseCase(ownerUpdateListing, { boatId, patch: { description: "A 55-footer with a flybridge." } }, manager)
    ).toEqual({ changed: false });
    expect(await boatEvents(boatId, EVENT_TYPES.BOAT_OWNER_LISTING_CHANGED)).toHaveLength(1);
  });

  it("keeps a photo on a live boat, and refuses another owner's boat", async () => {
    const { boatId } = await makeBoat({ ownerAccountId: owner.ownerAccountId });
    const me = await ownerOf(owner.ownerAccountId);
    await expect(
      runUseCase(ownerUpdateListing, { boatId, patch: { mainImage: null, galleryImages: [] } }, me)
    ).rejects.toBeInstanceOf(InvalidFields);
    await expect(
      runUseCase(ownerUpdateListing, { boatId, patch: { description: "Mine now" } }, stranger)
    ).rejects.toBeInstanceOf(AccessDenied);
    expect((await boatRow(boatId)).description).not.toBe("Mine now");
  });
});

describe("ownerSetApproval: Ask me before each booking", () => {
  it("lets the Owner role switch between Ask and Pre-approved", async () => {
    const { boatId } = await makeBoat({ ownerAccountId: owner.ownerAccountId });
    const me = await ownerOf(owner.ownerAccountId);
    expect((await boatRow(boatId)).ownerApproval).toBe("ASK");
    expect(await runUseCase(ownerSetApproval, { boatId, ownerApproval: "PRE_APPROVED" }, me)).toEqual({ changed: true });
    expect((await boatRow(boatId)).ownerApproval).toBe("PRE_APPROVED");
    expect(await runUseCase(ownerSetApproval, { boatId, ownerApproval: "PRE_APPROVED" }, me)).toEqual({ changed: false });
    expect(await runUseCase(ownerSetApproval, { boatId, ownerApproval: "ASK" }, me)).toEqual({ changed: true });
    const logged = await boatEvents(boatId, EVENT_TYPES.BOAT_SETTINGS_CHANGED);
    expect(logged.map((e) => e.summary)).toEqual(
      expect.arrayContaining([expect.stringMatching(/^The owner pre-approved bookings on /)])
    );
  });

  it("refuses a manager, another owner, an Instant Book boat and KOS fleet", async () => {
    const { boatId } = await makeBoat({ ownerAccountId: owner.ownerAccountId });
    const manager = await ownerOf(owner.ownerAccountId, "MANAGER");
    await expect(runUseCase(ownerSetApproval, { boatId, ownerApproval: "PRE_APPROVED" }, manager)).rejects.toBeInstanceOf(
      AccessDenied
    );
    await expect(runUseCase(ownerSetApproval, { boatId, ownerApproval: "PRE_APPROVED" }, stranger)).rejects.toBeInstanceOf(
      AccessDenied
    );

    const instant = await makeBoat({ ownerAccountId: owner.ownerAccountId, instantBook: true });
    const me = await ownerOf(owner.ownerAccountId);
    await expect(runUseCase(ownerSetApproval, { boatId: instant.boatId, ownerApproval: "ASK" }, me)).rejects.toBeInstanceOf(
      InvalidFields
    );
    expect((await boatRow(instant.boatId)).ownerApproval).toBe("PRE_APPROVED");

    const fleet = await makeBoat();
    const kos = await ownerOf(await houseOwnerAccountId());
    await expect(runUseCase(ownerSetApproval, { boatId: fleet.boatId, ownerApproval: "ASK" }, kos)).rejects.toBeInstanceOf(
      AccessDenied
    );
  });
});

describe("Connect a calendar, for owners", () => {
  it("lets the boat's owner account connect, pause and remove a calendar, and nobody else", async () => {
    const { boatId } = await makeBoat({ ownerAccountId: owner.ownerAccountId });
    const manager = await ownerOf(owner.ownerAccountId, "MANAGER");
    await expect(
      runUseCase(
        addExternalCalendar,
        { boatId, name: "Boatsetter", icalUrl: "https://www.boatsetter.com/calendar/abc.ics" },
        stranger
      )
    ).rejects.toBeInstanceOf(AccessDenied);

    const { id } = await runUseCase(
      addExternalCalendar,
      { boatId, name: "Boatsetter", icalUrl: "webcal://www.boatsetter.com/calendar/abc.ics" },
      manager
    );
    const [cal] = await db.select().from(boatExternalCalendars).where(eq(boatExternalCalendars.id, id));
    expect(cal).toMatchObject({ boatId, name: "Boatsetter", icalUrl: "https://www.boatsetter.com/calendar/abc.ics" });

    await expect(runUseCase(setExternalCalendarEnabled, { calendarId: id, enabled: false }, stranger)).rejects.toBeInstanceOf(
      AccessDenied
    );
    await runUseCase(setExternalCalendarEnabled, { calendarId: id, enabled: false }, manager);
    const [paused] = await db.select().from(boatExternalCalendars).where(eq(boatExternalCalendars.id, id));
    expect(paused.syncEnabled).toBe(false);

    await expect(runUseCase(removeExternalCalendar, { calendarId: id }, stranger)).rejects.toBeInstanceOf(AccessDenied);
    await runUseCase(removeExternalCalendar, { calendarId: id }, manager);
    expect(await db.select().from(boatExternalCalendars).where(eq(boatExternalCalendars.id, id))).toEqual([]);
  });
});
