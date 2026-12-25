import "server-only";

import { db } from "@/database/client";
import { listTripBoatMoves } from "@/features/history/queries/events.reads";
import { systemActor } from "@/shared/lib/auth/actor";
import { AccessDenied, parseOrThrow } from "@/shared/lib/errors";
import { runUseCase } from "@/shared/lib/use-case";
import { tripBoatIdOfToken } from "./domain/owner-link";
import type { OwnerCharterView } from "./owner-answer.types";
import { ownerCharterView } from "./owner-charter-view";
import { ownerLinkSeed, ownerLinkValid } from "./owner-link";
import { getBoatTitle, getOwnerAskFact } from "./queries/owner-asks.reads";
import { getUserName } from "./queries/trips.reads";
import { ownerAnswerSchema } from "./trip.validation";
import * as tripUseCases from "./use-cases";

/**
 * The answer link's door, /o/[token] (PORTALS 7.3, 9.11). No session: the
 * token is the key. It names the trip boat and is checked against it as it is
 * now, so a link from an older ask, a swap or an owner move is "not found"
 * (the page shows KOS's phone). Pay never shows here: every recipient of the
 * email has the same link, managers too (4.3). It works without signing in
 * and can be forwarded, so it names the guest by first name only, with no
 * contact or price (A2: those are in the portal).
 */

const LINK = systemActor("owner-link");
const NOT_FOUND = "That link doesn't work any more.";

/** The charter in answer mode. A bad or old link is a 404. */
export async function getOwnerAnswerPage(token: string): Promise<OwnerCharterView> {
  const tripBoatId = tripBoatIdOfToken(token.trim());
  const f = tripBoatId ? await getOwnerAskFact(db, tripBoatId) : null;
  if (
    !f ||
    !ownerLinkValid(
      token.trim(),
      ownerLinkSeed({
        id: f.tripBoatId,
        boatId: f.boatId,
        ownerAccountId: f.ownerAccountId,
        ownerAskedAt: f.ownerAskedAt,
      })
    )
  ) {
    throw new AccessDenied(NOT_FOUND, 404);
  }
  const [captainName, answeredBy, title, moves] = await Promise.all([
    f.captainUserId ? getUserName(db, f.captainUserId) : null,
    f.ownerConfirmedByUserId ? getUserName(db, f.ownerConfirmedByUserId) : null,
    getBoatTitle(db, f.boatId),
    listTripBoatMoves(db, f.tripBoatId),
  ]);
  const view = ownerCharterView(f, {
    now: new Date(),
    seesPay: false,
    seesGuest: false,
    captainName,
    answeredBy,
  });
  // The boat by its public title, as the owner portal's charter page names it.
  return { ...view, boatName: title ?? view.boatName, moves };
}

/** Yes, or no with its reason and the block tick (answerByLink). */
export async function answerByLink(
  token: string,
  raw: unknown
): Promise<tripUseCases.AnswerOutcome> {
  const answer = parseOrThrow(ownerAnswerSchema, raw);
  return runUseCase(tripUseCases.answerByLink, { token: token.trim(), ...answer }, LINK);
}

/** "Text me future requests" (agreeToTextsByLink). */
export async function agreeToTextsByLink(token: string): Promise<{ changed: boolean }> {
  return runUseCase(tripUseCases.agreeToTextsByLink, { token: token.trim() }, LINK);
}
