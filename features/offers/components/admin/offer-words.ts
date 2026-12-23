import type { BadgeTone } from "@/shared/components/ui/badge";
import { diffDays, teamToday } from "@/shared/domain/local-time";
import type { OfferOpenTo } from "@/shared/domain/values";
import { plural } from "@/shared/lib/utils/plural";
import { formatBps, formatCents } from "@/shared/money/cents";
import type { Cents } from "@/shared/money/types";
import { bookByDay, offerDayWords, offerSiteWords, offerStatus } from "../../domain/offer-rules";
import type { OfferListItem, OfferStatus } from "../../offer.types";

/** What the Offers pages say about an offer. Pure: the page passes `now`, so server and browser agree. */

/** The list's three pills. */
export const OFFER_GROUPS = ["live", "soon", "over"] as const;
export type OfferGroup = (typeof OFFER_GROUPS)[number];

export function offerGroup(status: OfferStatus): OfferGroup {
  if (status === "LIVE") return "live";
  return status === "COMING_UP" ? "soon" : "over";
}

/** One color, one meaning: green is on, blue is coming up, grey is over. */
export const STATUS_CHIP: Record<OfferStatus, { label: string; tone: BadgeTone }> = {
  LIVE: { label: "Live", tone: "success" },
  COMING_UP: { label: "Coming up", tone: "info" },
  ENDED: { label: "Ended", tone: "neutral" },
  USED_UP: { label: "Used up", tone: "neutral" },
  TURNED_OFF: { label: "Turned off", tone: "neutral" },
};

const dollars = (cents: Cents): string => formatCents(cents, { showZeroCents: false });

/** The figure of the deal, over the word "off": "10%", "$200". Null before one is picked. */
export function dealFigure(deal: Pick<OfferListItem, "percentBps" | "amountCents">): string | null {
  if (deal.percentBps !== null) return formatBps(deal.percentBps);
  return deal.amountCents !== null ? dollars(deal.amountCents) : null;
}

/** "Anyone, once each", "First booking only", "14 picked guests". */
export function whoWords(o: Pick<OfferListItem, "openTo" | "pickedCount">): string {
  if (o.openTo === "PICKED") return plural(o.pickedCount, "picked guest");
  return o.openTo === "FIRST_BOOKING" ? "First booking only" : "Anyone, once each";
}

/** "Charters of $2,000 or more", or null without a minimum. */
export function minimumWords(minCharterCents: Cents | null): string | null {
  return minCharterCents === null ? null : `Charters of ${dollars(minCharterCents)} or more`;
}

/** "Book by Jan 4", "Starts Dec 26, book by Jan 4", "No last day", "Ended Jan 4", "Turned off". */
export function daysWords(
  o: Pick<OfferListItem, "status" | "startsAt" | "endsAt">,
  now: Date
): string {
  const last = o.endsAt === null ? null : offerDayWords(o.endsAt, now);
  switch (o.status) {
    case "TURNED_OFF":
      return "Turned off";
    case "ENDED":
      return `Ended ${last}`;
    case "USED_UP":
      return "All used up";
    case "COMING_UP":
      return `Starts ${offerDayWords(o.startsAt, now)}${last ? `, book by ${last}` : ""}`;
    case "LIVE":
      return last ? `Book by ${last}` : "No last day";
  }
}

/** Against the limit: "9 of 50 used", "9 used", "Not used yet". */
export function usedWords(o: Pick<OfferListItem, "used" | "maxUses">): string {
  if (o.maxUses !== null) {
    return `${o.used.toLocaleString("en-US")} of ${o.maxUses.toLocaleString("en-US")} used`;
  }
  return o.used === 0 ? "Not used yet" : `${o.used.toLocaleString("en-US")} used`;
}

/** How full the uses bar is, 0 to 100. Null without a limit: there's nothing to fill. */
export function usedPercent(o: Pick<OfferListItem, "used" | "maxUses">): number | null {
  return o.maxUses === null ? null : Math.min(100, Math.round((o.used / o.maxUses) * 100));
}

/** Few enough left to say so. */
const FEW_LEFT = 3;

/** The orange chip on a live offer about to stop: "3 left", "Last day", "Ends tomorrow". */
export function hurryWords(
  o: Pick<OfferListItem, "status" | "used" | "maxUses" | "endsAt">,
  now: Date
): string | null {
  if (o.status !== "LIVE") return null;
  // One made for two or three uses isn't running out until someone uses it.
  const left = o.maxUses === null || o.used === 0 ? null : o.maxUses - o.used;
  if (left !== null && left <= FEW_LEFT) return `${left} left`;
  if (o.endsAt === null) return null;
  const days = diffDays(bookByDay(o.endsAt), teamToday(now));
  if (days > 1) return null;
  return days === 1 ? "Ends tomorrow" : "Last day";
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

/** Said once an offer is turned on: "HOLIDAY is on", and whatever still keeps it from working. */
export function turnedOnWords(
  o: Pick<OfferListItem, "code" | "startsAt" | "endsAt" | "maxUses" | "used">,
  now: Date
): string {
  switch (offerStatus({ ...o, turnedOffAt: null }, o.used, now)) {
    case "ENDED":
      return `${o.code} is on, but its last day was ${offerDayWords(o.endsAt!, now)}`;
    case "USED_UP":
      return `${o.code} is on, but it's used up`;
    case "COMING_UP":
      return `${o.code} is on, and starts ${offerDayWords(o.startsAt, now)}`;
    default:
      return `${o.code} is on`;
  }
}

/** What to do with a new offer's link: who finds the code filled in depends on who it's for. */
export const LINK_WORDS: Record<OfferOpenTo, string> = {
  ANYONE:
    "Copy the link and send it out. Whoever opens it finds the code filled in when they book.",
  FIRST_BOOKING:
    "Copy the link and send it out. It works for guests who haven't booked with KOS before.",
  PICKED:
    "Send the link to the guests you picked. They sign in, and the code is filled in when they book.",
};

/** The link that puts the code on a guest's booking (app/offer/[code]). */
export const offerPath = (code: string): string => `/offer/${code}`;

export const OFFERS_PATH = "/admin/marketing/offers";
