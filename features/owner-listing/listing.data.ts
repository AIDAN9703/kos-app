import "server-only";

import { cache } from "react";
import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { resolveMakeAndModel } from "@/features/boat-catalog/boat-catalog.service";
import { placeLabel } from "@/features/boats/boat-place";
import { blocksAhead } from "@/features/boats/queries/boat-busy.reads";
import {
  insuranceOnNewClock,
  moveBlocker,
  moveTarget,
} from "@/features/boats/use-cases/region-move";
import { OWNER_MEMBERS } from "@/features/owner-accounts/domain/staff-access";
import { ensureAccountFor } from "@/features/owner-accounts/owner-accounts.service";
import { assertRegionTakesNew } from "@/features/settings/use-cases";
import { endOfLocalDay } from "@/shared/domain/local-time";
import { ownerActor } from "@/shared/lib/auth/actor";
import { AccessDenied, InvalidFields, parseOrThrow, UserFacingError } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { holdsAdminPortal } from "@/shared/lib/auth/permissions";
import { assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import { isUuid } from "@/shared/lib/utils/general-utils";
import { missingForReview } from "./listing-progress";
import { defaultListingName } from "./listing.constants";
import * as listingService from "./listing.service";
import type { ListingDraft, ListingRecord } from "./listing.types";
import { basicsSchema, stepSchemas, type EditableStep } from "./listing.validation";
import * as listingUseCases from "./use-cases";

/**
 * "List your boat" data layer. Anyone signed in may start a listing (that
 * gives them an owner account, with them as its Owner); after that every
 * read and write is scoped to self-listed boats of owners they're in.
 * Trips and prices are boat_rate rows, set by the account's Owners; a
 * Manager sees the trip lengths without money (rule 11.5) and can't send or
 * delete the listing. There is no review queue (rule 3.4): a finished
 * listing goes to the KOS team, who get a notice, set its margin and turn it
 * on in the boat form.
 */

const notYours = () => new UserFacingError("That listing isn't yours or no longer exists.", 404);

/** The person's role in the listing's owner, or a 404 when it isn't theirs. */
async function myListingOwner(userId: string, boatId: string) {
  const owner = isUuid(boatId) ? await listingService.listingOwner(userId, boatId) : null;
  if (!owner) throw notYours();
  return owner;
}

/**
 * The flow's view of a listing. The Owner role gets the money and how guest
 * prices follow it (the server's own rule: shared/money guestPriceFromNet at
 * the policy's rounding); a Manager gets the trip lengths only.
 */
async function listingView(
  { markupPercent, trips, ...record }: ListingRecord,
  canSeeMoney: boolean
): Promise<ListingDraft> {
  if (!canSeeMoney) {
    return {
      ...record,
      trips: trips.map((t) => ({ hours: t.hours, price: null, ownerRate: null })),
      canSeeMoney: false,
      pricing: null,
    };
  }
  const policy = await getPolicy(db);
  return {
    ...record,
    trips,
    canSeeMoney: true,
    pricing: { markupPercent, roundingCents: policy.priceRoundingCents },
  };
}

/**
 * Starts a listing, under an owner they're an Owner of or a new one. A login
 * that opens the admin portal is put in an owner only with owner:members
 * (an admin), as with invites (owner-accounts.data.ts).
 */
export async function startListing(input: unknown): Promise<string> {
  const me = await assertSignedIn("Sign in to list your boat");
  if (holdsAdminPortal(me.roles) && !can(me, OWNER_MEMBERS)) {
    throw new AccessDenied("You're on the KOS team: add boats from the admin instead.");
  }
  const { make, model, ...basics } = parseOrThrow(basicsSchema, input);
  const ownerAccountId = await ensureAccountFor({
    id: me.id,
    name: [me.firstName, me.lastName].filter(Boolean).join(" ") || me.name || me.email,
    email: me.email,
    phone: me.phoneNumber,
  });
  // Owners pick from the catalog; "Other" (or anything unlisted) stays empty for KOS to fill in.
  const catalog = await resolveMakeAndModel({ make, model }, { canAdd: false });
  return listingService.createDraft(
    ownerAccountId,
    { ...basics, makeId: catalog.makeId, modelId: catalog.modelId },
    defaultListingName({ ...basics, make: catalog.makeName, model: catalog.modelName })
  );
}

export const getMyListing = cache(async (boatId: string): Promise<ListingDraft | null> => {
  const me = await assertSignedIn();
  if (!isUuid(boatId)) return null;
  const [owner, record] = await Promise.all([
    listingService.listingOwner(me.id, boatId),
    listingService.getDraft(me.id, boatId),
  ]);
  if (!owner || !record) return null;
  return listingView(record, owner.role === "OWNER");
});

/** Saves one step of the owner's own listing; only that step's fields. */
export async function saveListingStep(boatId: string, step: EditableStep, input: unknown) {
  const me = await assertSignedIn();
  if (!isUuid(boatId)) throw new UserFacingError("Listing not found", 404);

  switch (step) {
    case "trips": {
      const { trips, captainArrangement, fuelIncluded } = parseOrThrow(stepSchemas.trips, input);
      const owner = await myListingOwner(me.id, boatId);
      if (owner.role !== "OWNER") {
        throw new AccessDenied("Only the boat's owner sets what it earns.");
      }
      return runUseCase(
        listingUseCases.saveListingTrips,
        {
          boatId,
          trips: trips.map((t) => ({ hours: t.hours, netCents: Math.round(t.rate * 100) })),
          captainArrangement,
          fuelIncluded,
        },
        ownerActor(me, owner.ownerAccountId, owner.role)
      );
    }
    case "photos": {
      const { images } = parseOrThrow(stepSchemas.photos, input);
      return listingService.updateDraft(me.id, boatId, {
        mainImage: images[0] ?? null,
        galleryImages: images.slice(1),
      });
    }
    case "basics": {
      const { make, model, ...basics } = parseOrThrow(stepSchemas.basics, input);
      const draft = await listingService.getDraft(me.id, boatId);
      if (!draft) throw notYours();
      const catalog = await resolveMakeAndModel({ make, model }, { canAdd: false });
      // A name the owner never changed keeps describing the boat.
      const name =
        draft.name === defaultListingName(draft)
          ? defaultListingName({ ...basics, make: catalog.makeName, model: catalog.modelName })
          : draft.name;
      return listingService.updateDraft(me.id, boatId, {
        ...basics,
        name,
        makeId: catalog.makeId,
        modelId: catalog.modelId,
      });
    }
    case "location": {
      const { regionId, ...location } = parseOrThrow(stepSchemas.location, input);
      const draft = await listingService.getDraft(me.id, boatId);
      if (!draft) throw notYours();
      // Once KOS has turned the listing on, its region is the team's to change.
      if (draft.status === "APPROVED" || regionId === draft.regionId) {
        return listingService.updateDraft(me.id, boatId, location);
      }
      // A new listing can't go into a switched-off region.
      await assertRegionTakesNew(db, regionId, "boats", "public");
      const to = await moveTarget(db, regionId);
      // Days blocked on it would move to other hours on another clock. A listing has no trips yet.
      const blocker = moveBlocker(draft, to, [], await blocksAhead(db, boatId, new Date()));
      if (blocker) throw new InvalidFields({ regionId: [blocker] });
      return listingService.updateDraft(me.id, boatId, {
        ...location,
        regionId,
        // The insurance keeps its last day, now on the new region's clock.
        insuranceExpiry:
          draft.insuranceExpiry &&
          insuranceOnNewClock(draft.insuranceExpiry, draft.timezone, to.timezone),
      });
    }
    case "details": {
      const { name, ...rest } = parseOrThrow(stepSchemas.details, input);
      // name is required on the boat; keep the year/make/model one if cleared.
      return listingService.updateDraft(me.id, boatId, name ? { ...rest, name } : rest);
    }
    case "rules":
      return listingService.updateDraft(me.id, boatId, parseOrThrow(stepSchemas.rules, input));
    case "documents": {
      const { insuranceExpiry, ...documents } = parseOrThrow(stepSchemas.documents, input);
      const draft = await listingService.getDraft(me.id, boatId);
      if (!draft) throw notYours();
      return listingService.updateDraft(me.id, boatId, {
        ...documents,
        // Covered to the end of the day on the boat's clock; undefined keeps the date it has.
        insuranceExpiry:
          insuranceExpiry == null
            ? insuranceExpiry
            : endOfLocalDay(insuranceExpiry, draft.timezone),
      });
    }
  }
}

/**
 * Sends the finished listing to the KOS team (the boat's Owner only): they
 * get a notice, set its margin and turn it on.
 */
export async function submitMyListing(boatId: string): Promise<void> {
  const me = await assertSignedIn();
  const owner = await myListingOwner(me.id, boatId);
  if (owner.role !== "OWNER") {
    throw new AccessDenied("Only the boat's owner can send the listing to KOS.");
  }
  const draft = await listingService.getDraft(me.id, boatId);
  if (!draft) throw notYours();
  const missing = missingForReview(draft);
  if (missing.length > 0)
    throw new UserFacingError(`Almost there: ${missing[0].message.toLowerCase()}.`);
  await runUseCase(
    listingUseCases.submitListing,
    { boatId },
    ownerActor(me, owner.ownerAccountId, owner.role)
  );
}

/** Pulls a listing that isn't submitted (the boat's Owner only). */
export async function deleteMyListing(boatId: string): Promise<void> {
  const me = await assertSignedIn();
  const owner = await myListingOwner(me.id, boatId);
  if (owner.role !== "OWNER")
    throw new AccessDenied("Only the boat's owner can delete the listing.");
  await listingService.deleteDraft(me.id, boatId);
}

/** The owner pauses or resumes a listing KOS has turned on. */
export async function setMyListingLive(boatId: string, live: boolean): Promise<void> {
  const me = await assertSignedIn();
  if (!isUuid(boatId)) throw new UserFacingError("Listing not found", 404);
  if (live) {
    const draft = await listingService.getDraft(me.id, boatId);
    if (!draft) throw notYours();
    // The same two checks as when staff turn a boat on.
    if (draft.status === "APPROVED" && !placeLabel(draft.locationLabel)) {
      throw new UserFacingError("Set where the boat leaves from before it goes live.", 409);
    }
    await assertRegionTakesNew(db, draft.regionId, "boats", "public");
  }
  await listingService.setListingLive(me.id, boatId, live);
}

/** Upload route: boat photos and the policy are allowed for staff and for the boat's owner account. */
export async function mayAddPhotosTo(userId: string, boatId: string): Promise<boolean> {
  // Any of their owner account's boats, KOS-managed ones included (PORTALS 4.2, rule 3.4).
  return isUuid(boatId) && listingService.isMembersBoat(userId, boatId);
}
