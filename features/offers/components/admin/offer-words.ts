import type { BadgeTone } from "@/shared/components/ui/badge";
import { diffDays, teamToday } from "@/shared/domain/local-time";
import type { OfferOpenTo } from "@/shared/domain/values";
import { plural } from "@/shared/lib/utils/plural";
import { formatBps, formatCents } from "@/shared/money/cents";
import type { Cents } from "@/shared/money/types";
import { bookByDay, offerDayWords, offerSiteWords, offerStatus } from "../../domain/offer-rules";
import type { OfferListItem, OfferStatus } from "../../offer.types";

/** What the Offers pages say about an offer. Pure: the page passes `now`, so server and browser agree. */

export const OFFERS_PATH = "/admin/marketing/offers";

/** The list's pills after All, as they are in its address (?show=live). */
export const OFFER_GROUPS = ["live", "soon", "over"] as const;
export type OfferGroup = (typeof OFFER_GROUPS)[number];

export function offerGroup(status: OfferStatus): OfferGroup {
  if (status === "LIVE") return "live";
  return status === "COMING_UP" ? "soon" : "over";
}

/** One color, one meaning: green is active, blue is scheduled, grey has ended. */
export const STATUS_CHIP: Record<OfferStatus, { label: string; tone: BadgeTone }> = {
  LIVE: { label: "Active", tone: "success" },
  COMING_UP: { label: "Scheduled", tone: "info" },
  ENDED: { label: "Expired", tone: "neutral" },
  USED_UP: { label: "Limit reached", tone: "neutral" },
  TURNED_OFF: { label: "Deactivated", tone: "neutral" },
};

const dollars = (cents: Cents): string => formatCents(cents, { showZeroCents: false });

/** The discount as a figure: "10%", "$200". Null before there is one. */
export function dealFigure(deal: Pick<OfferListItem, "percentBps" | "amountCents">): string | null {
  if (deal.percentBps !== null) return formatBps(deal.percentBps);
  return deal.amountCents !== null ? dollars(deal.amountCents) : null;
}

/** The discount in full: "10% off the charter price". Null before there is one. */
export function discountWords(
  deal: Pick<OfferListItem, "percentBps" | "amountCents">
): string | null {
  const figure = dealFigure(deal);
  return figure && `${figure} off the charter price`;
}

/** Who may redeem it. The offer form's three choices, and what every page calls them. */
export const ELIGIBILITY: Record<OfferOpenTo, string> = {
  ANYONE: "All customers",
  FIRST_BOOKING: "New customers only",
  PICKED: "Specific customers",
};

/** "All customers", "New customers only", "Specific customers (14)". */
export function eligibilityWords(o: Pick<OfferListItem, "openTo" | "pickedCount">): string {
  const words = ELIGIBILITY[o.openTo];
  return o.pickedCount > 0 ? `${words} (${o.pickedCount.toLocaleString("en-US")})` : words;
}

/** "Charters of $2,000 or more", or null without a minimum. */
export function minimumWords(minCharterCents: Cents | null): string | null {
  return minCharterCents === null ? null : `Charters of ${dollars(minCharterCents)} or more`;
}

/** "Unlimited uses, one per customer", "50 uses, one per customer". */
export function limitWords(maxUses: number | null): string {
  return `${maxUses === null ? "Unlimited uses" : plural(maxUses, "use")}, one per customer`;
}

type Days = Pick<OfferListItem, "startsAt" | "endsAt">;

/** Its active dates: "Dec 20–Jan 4", or "From Dec 20" with no end date. */
export function datesWords(o: Days, now: Date): string {
  const starts = offerDayWords(o.startsAt, now);
  return o.endsAt === null ? `From ${starts}` : `${starts}–${offerDayWords(o.endsAt, now)}`;
}

/** What matters next: "Ends Jan 4", "Starts Dec 26, ends Jan 4", "No end date", "Expired Jan 4". */
export function daysWords(o: Days & Pick<OfferListItem, "status">, now: Date): string {
  const last = o.endsAt === null ? null : offerDayWords(o.endsAt, now);
  switch (o.status) {
    case "TURNED_OFF":
    case "USED_UP":
      return STATUS_CHIP[o.status].label;
    case "ENDED":
      return `Expired ${last}`;
    case "COMING_UP":
      return `Starts ${offerDayWords(o.startsAt, now)}${last ? `, ends ${last}` : ""}`;
    case "LIVE":
      return last ? `Ends ${last}` : "No end date";
  }
}

/** Its redemptions, against the limit when there is one: "9 of 50", "9", "0". */
export function usedWords(o: Pick<OfferListItem, "used" | "maxUses">): string {
  const used = o.used.toLocaleString("en-US");
  return o.maxUses === null ? used : `${used} of ${o.maxUses.toLocaleString("en-US")}`;
}

/** How full the redemptions bar is, 0 to 100. Null without a limit: there's nothing to fill. */
export function usedPercent(o: Pick<OfferListItem, "used" | "maxUses">): number | null {
  return o.maxUses === null ? null : Math.min(100, Math.round((o.used / o.maxUses) * 100));
}

/** Few enough left to say so. */
const FEW_LEFT = 3;

/** Said in amber of an active offer about to stop: "3 remaining", "Ends today", "Ends tomorrow". */
export function hurryWords(
  o: Pick<OfferListItem, "status" | "used" | "maxUses" | "endsAt">,
  now: Date
): string | null {
  if (o.status !== "LIVE") return null;
  // One made for two or three uses isn't running out until someone uses it.
  const left = o.maxUses === null || o.used === 0 ? null : o.maxUses - o.used;
  if (left !== null && left <= FEW_LEFT) return `${left} remaining`;
  if (o.endsAt === null) return null;
  const days = diffDays(bookByDay(o.endsAt), teamToday(now));
  if (days > 1) return null;
  return days === 1 ? "Ends tomorrow" : "Ends today";
}

/** Under its end date: "12 days left", "Ends today", "Starts Dec 26". Null once it has stopped. */
export function timeLeftWords(o: Days & Pick<OfferListItem, "status">, now: Date): string | null {
  if (o.status === "COMING_UP") return `Starts ${offerDayWords(o.startsAt, now)}`;
  if (o.status !== "LIVE" || o.endsAt === null) return null;
  const days = diffDays(bookByDay(o.endsAt), teamToday(now));
  return days < 1 ? "Ends today" : `${plural(days, "day")} left`;
}

/** What the website says of it now: "Shown", "Shown from Dec 26", "Not shown". */
export function siteWords(
  o: Pick<OfferListItem, "status" | "showOnSite" | "startsAt">,
  now: Date
): string {
  if (!o.showOnSite || offerGroup(o.status) === "over") return "Not shown";
  return o.status === "LIVE" ? "Shown" : `Shown from ${offerDayWords(o.startsAt, now)}`;
}

/** The line visitors read, while the website shows it. */
export function siteLine(o: OfferListItem, now: Date): string | null {
  return siteWords(o, now) === "Not shown" ? null : offerSiteWords(o, now);
}

/** An offer on the form, as far as it's filled in. */
export interface DraftOffer extends Omit<OfferListItem, "id" | "name" | "booked"> {
  /** Limited, with no total to go by yet: `maxUses` is null, and it isn't unlimited. */
  limitMissing: boolean;
}

/** Its terms as they will apply, a line each: what the form's Summary says under the discount. */
export function termLines(o: DraftOffer, now: Date): string[] {
  const minimum = minimumWords(o.minCharterCents);
  const from = offerDayWords(o.startsAt, now);
  return [
    ...(minimum ? [minimum] : []),
    eligibilityWords(o),
    o.endsAt === null ? `Active from ${from}, no end date` : `Active ${datesWords(o, now)}`,
    o.limitMissing ? "One use per customer" : limitWords(o.maxUses),
    o.showOnSite ? "Shown on website" : "Not shown on website",
  ];
}

/** Said once an offer is activated again, with whatever still keeps it from working. */
export function activatedWords(
  o: Pick<OfferListItem, "code" | "startsAt" | "endsAt" | "maxUses" | "used">,
  now: Date
): string {
  switch (offerStatus({ ...o, turnedOffAt: null }, o.used, now)) {
    case "ENDED":
      return `${o.code} activated, but it expired ${offerDayWords(o.endsAt!, now)}`;
    case "USED_UP":
      return `${o.code} activated, but its usage limit is reached`;
    case "COMING_UP":
      return `${o.code} activated, starting ${offerDayWords(o.startsAt, now)}`;
    default:
      return `${o.code} activated`;
  }
}

/** What to do with a new offer's link: who finds the code filled in depends on its eligibility. */
export const LINK_WORDS: Record<OfferOpenTo, string> = {
  ANYONE: "Share the link to fill in the code automatically at checkout.",
  FIRST_BOOKING:
    "Share the link to fill in the code automatically at checkout. It applies to first bookings only.",
  PICKED:
    "Share the link with the selected customers. The code is filled in at checkout once they sign in.",
};
