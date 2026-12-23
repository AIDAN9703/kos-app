import { formatInTimeZone } from "date-fns-tz";
import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { offerDayWords, offerGives } from "@/features/offers/domain/offer-rules";
import type { OfferListItem } from "@/features/offers/offer.types";
import { TEAM_TIMEZONE } from "@/shared/domain/local-time";

/**
 * The offer in a marketing email (a campaign's, or the welcome email's): which ones can go in one,
 * what the email says of it, and whether it will work the day the email goes. Pure: the send asks
 * these on fresh data, and the screens show the same words first.
 */

/** An offer as the marketing screens show it. */
export function toCampaignOffer(
  o: Pick<
    OfferListItem,
    | "id"
    | "code"
    | "name"
    | "percentBps"
    | "amountCents"
    | "minCharterCents"
    | "openTo"
    | "startsAt"
    | "endsAt"
    | "status"
  >
): CampaignOffer {
  return {
    id: o.id,
    code: o.code,
    name: o.name,
    gives: offerGives(o),
    openTo: o.openTo,
    startsAt: o.startsAt,
    endsAt: o.endsAt,
    status: o.status,
  };
}

/** What the email shows of it, the last day as "Mon, Jan 4". */
export function offerForEmail(
  o: Pick<CampaignOffer, "code" | "gives" | "endsAt">,
  now: Date
): CampaignEmailOffer {
  const { code, gives, endsAt } = o;
  if (endsAt === null) return { code, gives, bookBy: null };
  const weekday = formatInTimeZone(endsAt, TEAM_TIMEZONE, "EEE");
  return { code, gives, bookBy: `${weekday}, ${offerDayWords(endsAt, now)}` };
}

/** Whether it can be picked for an email: on now or soon, and for whoever is on the list. */
export function canGoInEmail(o: Pick<CampaignOffer, "openTo" | "status">): boolean {
  return (o.status === "LIVE" || o.status === "COMING_UP") && o.openTo !== "PICKED";
}

/** Said when one that can't is picked anyway (an old tab, or it changed meanwhile). */
export const CANT_GO_IN_EMAIL =
  "That offer can't go in an email now. Pick one that's on or coming up, and isn't only for picked guests.";

const PICK_ANOTHER = "Pick another offer, or send it without one.";

/** Why the code won't work for the people who get it when it goes out at `goesAt`, or null. */
export function offerSendProblem(
  o: Pick<CampaignOffer, "code" | "openTo" | "startsAt" | "endsAt" | "status">,
  goesAt: Date
): string | null {
  const day = (at: Date) => offerDayWords(at, goesAt);
  if (o.status === "TURNED_OFF") return `${o.code} is turned off. ${PICK_ANOTHER}`;
  if (o.status === "ENDED") return `${o.code} ended on ${day(o.endsAt!)}. ${PICK_ANOTHER}`;
  if (o.status === "USED_UP") return `${o.code} is used up. ${PICK_ANOTHER}`;
  if (o.openTo === "PICKED") {
    return `${o.code} works only for the guests picked for it. ${PICK_ANOTHER}`;
  }
  if (o.startsAt > goesAt) {
    return `${o.code} doesn't start until ${day(o.startsAt)}. Send this then or later, or pick another offer.`;
  }
  if (o.endsAt !== null && o.endsAt < goesAt) {
    return `${o.code} ends on ${day(o.endsAt)}, before this goes out. Send this sooner, or pick another offer.`;
  }
  return null;
}
