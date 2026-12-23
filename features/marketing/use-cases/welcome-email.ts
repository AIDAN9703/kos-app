import { logEvent } from "@/features/history/log";
import { getOfferSummary } from "@/features/offers/queries/offers.reads";
import { EVENT_TYPES } from "@/shared/domain/event-types";
import { actorFields } from "@/shared/lib/auth/actor";
import { InvalidFields, UserFacingError } from "@/shared/lib/errors";
import type { Ctx, UseCase } from "@/shared/lib/use-case";
import {
  canGoInEmail,
  CANT_GO_IN_EMAIL,
  offerSendProblem,
  toCampaignOffer,
} from "../domain/campaign-offer";
import { welcomeProblem } from "../domain/welcome-email";
import { lockWelcomeSettings, updateWelcomeSettings } from "../queries/welcome.writes";
import { requireMarketing } from "./campaign-drafts";

/** The offer's code, or InvalidFields when it can't go in an email (one coming up can: it starts later). */
async function usableCode(ctx: Ctx, offerId: string): Promise<string> {
  const found = await getOfferSummary(ctx.tx, offerId, ctx.now);
  const offer = found && toCampaignOffer(found);
  if (offer && canGoInEmail(offer)) return offer.code;
  const problem = (offer && offerSendProblem(offer, ctx.now)) ?? CANT_GO_IN_EMAIL;
  throw new InvalidFields({ offerId: [problem] }, problem);
}

function summaryOf(turned: "on" | "off" | null, code: string | null): string {
  if (turned === "off") return "Welcome email turned off";
  if (turned === "on") return `Welcome email turned on, with ${code ?? "no offer"}`;
  return code ? `Welcome email's offer changed to ${code}` : "Welcome email's offer taken out";
}

/**
 * Turns the welcome email on or off, or picks its offer (rule 14.6; marketing:send). What's left
 * out stays as it is: the page that asks may be old, so pressing one never undoes someone else's
 * other. Turned on, it goes to people who sign up from then: off and on again starts over, so nobody from while it was
 * off gets one. It can't be turned on without the company's mailing address. An offer that has
 * ended since it was picked can stay, and never keeps it from being turned off. Saving what's
 * already there writes nothing.
 */
export const saveWelcomeEmail: UseCase<{ on?: boolean; offerId?: string | null }, void> = async (
  ctx,
  input
) => {
  requireMarketing(ctx);
  const before = await lockWelcomeSettings(ctx.tx);
  const on = input.on ?? before.onAt !== null;
  const offerId = input.offerId === undefined ? before.offerId : input.offerId;
  const turned = on === (before.onAt !== null) ? null : on ? "on" : "off";
  const newOffer = offerId !== before.offerId;
  if (!turned && !newOffer) return;

  if (turned === "on") {
    const problem = welcomeProblem(before.mailingAddress);
    if (problem) throw new UserFacingError(problem);
  }
  const code =
    offerId !== null && (newOffer || turned === "on") ? await usableCode(ctx, offerId) : null;

  const after = { onAt: on ? (before.onAt ?? ctx.now) : null, offerId };
  await updateWelcomeSettings(ctx.tx, after);
  await logEvent(ctx, {
    subjectUserId: actorFields(ctx.actor).actorUserId ?? undefined,
    type: EVENT_TYPES.WELCOME_EMAIL_CHANGED,
    summary: summaryOf(turned, code),
    before: { onAt: before.onAt, offerId: before.offerId },
    after,
    data: code ? { code } : undefined,
  });
};
