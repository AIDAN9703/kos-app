import { formatInTimeZone } from "date-fns-tz";
import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import type { CampaignOffer } from "@/features/marketing/marketing.types";
import { textDueAt } from "./campaign-text";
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
  "This offer can't be used in an email. Select one that is active or scheduled, and not limited to specific customers.";

const PICK_ANOTHER = "Select another offer, or remove it.";

/** Why the code won't work for the people texted it after an email that goes at `emailAt`, or null. */
export function offerTextProblem(
  o: Pick<CampaignOffer, "code" | "endsAt">,
  emailAt: Date
): string | null {
  const textAt = textDueAt(emailAt);
  if (o.endsAt === null || o.endsAt >= textAt) return null;
  return `${o.code} ends on ${offerDayWords(o.endsAt, emailAt)}, before the SMS is sent. Schedule the campaign earlier, or remove the SMS.`;
}

/** Why the code won't work for the people who get it when it goes out at `goesAt`, or null. */
export function offerSendProblem(
  o: Pick<CampaignOffer, "code" | "openTo" | "startsAt" | "endsAt" | "status">,
  goesAt: Date
): string | null {
  const day = (at: Date) => offerDayWords(at, goesAt);
  if (o.status === "TURNED_OFF") return `${o.code} is deactivated. ${PICK_ANOTHER}`;
  if (o.status === "ENDED") return `${o.code} expired on ${day(o.endsAt!)}. ${PICK_ANOTHER}`;
  if (o.status === "USED_UP") return `${o.code} has reached its usage limit. ${PICK_ANOTHER}`;
  if (o.openTo === "PICKED") {
    return `${o.code} is limited to specific customers. ${PICK_ANOTHER}`;
  }
  if (o.startsAt > goesAt) {
    return `${o.code} starts on ${day(o.startsAt)}. Schedule the email for that date or later, or select another offer.`;
  }
  if (o.endsAt !== null && o.endsAt < goesAt) {
    return `${o.code} ends on ${day(o.endsAt)}, before the email is sent. Select an earlier date or another offer.`;
  }
  return null;
}
