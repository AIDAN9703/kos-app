import "server-only";

import { db } from "@/database/client";
import { getPolicy } from "@/features/app-settings/queries/policy.reads";
import { staffActor } from "@/shared/lib/auth/actor";
import type { SessionUser } from "@/shared/lib/auth/session-user";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { assertCan, assertSignedIn, can } from "@/shared/lib/utils/auth-utils";
import type { Bps } from "@/shared/money";
import type { OfferPage, OffersPage } from "./offer.types";
import { offerFieldsSchema, offerIdSchema, turnOfferSchema } from "./offers.validation";
import { listOfferTrips, offerMoney } from "./queries/offer-results.reads";
import { getOfferSummary, listOfferGuests, listOffers } from "./queries/offers.reads";
import * as offerUseCases from "./use-cases";

/**
 * Marketing > Offers. Making and changing an offer is a discount: trip:discount (admins, super
 * admins). marketing:send opens the pages to read, with the counts and nothing else: what is null
 * for them is left out here, on the server, never by the page. Each part has its own permission:
 * the money trip:view-economics, the guests' trips trip:view-all, the picked guests trip:discount.
 *
 * A guest's own code is my-offer.data.ts. Putting a code on a trip is the trips doors'.
 */

const mayEdit = (user: SessionUser): boolean => can(user, { trip: ["discount"] });

async function assertMayOpen(): Promise<SessionUser> {
  const user = await assertSignedIn();
  if (!mayEdit(user) && !can(user, { marketing: ["send"] })) throw new AccessDenied();
  return user;
}

/** Every offer with its counts, the newest first. */
export async function getOffersPage(): Promise<OffersPage> {
  const user = await assertMayOpen();
  return { offers: await listOffers(db, new Date()), canEdit: mayEdit(user) };
}

/** One offer, or null when there isn't one with this id (the page's not found). */
export async function getOfferPage(offerId: string): Promise<OfferPage | null> {
  const user = await assertMayOpen();
  const offer = await getOfferSummary(db, offerId, new Date());
  if (!offer) return null;
  const [money, trips, picked] = await Promise.all([
    can(user, { trip: ["view-economics"] }) ? offerMoney(db, offer.id) : null,
    can(user, { trip: ["view-all"] }) ? listOfferTrips(db, offer.id) : null,
    mayEdit(user) ? listOfferGuests(db, offer.id) : null,
  ]);
  return { ...offer, canEdit: mayEdit(user), money, trips, picked };
}

/** What Make an offer works its example out with (offerExample shows KOS's margin). */
export async function getOfferFormFacts(): Promise<{ serviceFeeBps: Bps }> {
  await assertCan({ trip: ["discount"] });
  return { serviceFeeBps: (await getPolicy(db)).serviceFeeBps };
}

export async function createOffer(raw: unknown): Promise<{ offerId: string }> {
  const user = await assertCan({ trip: ["discount"] });
  const fields = parseOrThrow(offerFieldsSchema, raw);
  return runUseCase(offerUseCases.createOffer, fields, staffActor(user));
}

/** Saves the whole form: { offerId, fields }. */
export async function changeOffer(raw: unknown): Promise<void> {
  const user = await assertCan({ trip: ["discount"] });
  const { offerId } = parseOrThrow(offerIdSchema, raw);
  // The fields on their own, so what's wrong comes back under each field's name.
  const fields = parseOrThrow(offerFieldsSchema, (raw as { fields?: unknown }).fields);
  await runUseCase(offerUseCases.changeOffer, { offerId, fields }, staffActor(user));
}

/** Turns it on or off: { offerId, on }. */
export async function turnOffer(raw: unknown): Promise<void> {
  const user = await assertCan({ trip: ["discount"] });
  const input = parseOrThrow(turnOfferSchema, raw);
  await runUseCase(offerUseCases.turnOffer, input, staffActor(user));
}

/** Deletes an offer that is on no trip and in no marketing email. */
export async function deleteOffer(raw: unknown): Promise<void> {
  const user = await assertCan({ trip: ["discount"] });
  const input = parseOrThrow(offerIdSchema, raw);
  await runUseCase(offerUseCases.deleteOffer, input, staffActor(user));
}
