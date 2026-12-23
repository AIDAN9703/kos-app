import { clicksCounted, shareWords } from "@/features/marketing/domain/campaign-results";
import type {
  CalendarCampaign,
  CalendarOffer,
  CampaignListItem,
  CampaignResults,
  MarketingOverview,
} from "@/features/marketing/marketing.types";
import { datesWords } from "@/features/offers/components/admin/offer-words";
import { offerEndsAt, offerStartsAt } from "@/features/offers/domain/offer-rules";
import { TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import { localDayWords, timeWords } from "@/shared/domain/when-words";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import { teamDay, teamTime } from "../screen-words";

/** What the Overview, the Calendar and the Campaigns list say. Pure: the page passes `now`. */

export const CAMPAIGNS_PATH = "/admin/marketing/campaigns";
export const CALENDAR_PATH = "/admin/marketing/calendar";
export const WELCOME_PATH = "/admin/marketing/welcome";
export const MAILING_LIST_PATH = "/admin/marketing/mailing-list";

/** The page that starts a campaign, for a day or with an offer. */
export function newCampaignPath(with_: { day?: LocalDate; offer?: string } = {}): string {
  const query = new URLSearchParams(with_).toString();
  return `${CAMPAIGNS_PATH}/new${query ? `?${query}` : ""}`;
}

const count = (n: number): string => n.toLocaleString("en-US");

/** When it went, when it goes, or the day a draft is planned for. */
export function whenWords(
  c: Pick<CampaignListItem, "status" | "plannedFor" | "scheduledAt" | "sentAt">,
  now: Date
): string {
  if (c.status === "DRAFT") {
    return c.plannedFor ? `Planned for ${localDayWords(c.plannedFor, now)}` : "Not scheduled";
  }
  if (c.status === "SCHEDULED") return c.scheduledAt ? teamTime(c.scheduledAt, now) : "";
  const at = c.sentAt ?? c.scheduledAt;
  return at ? teamDay(at, now) : "";
}

/**
 * A phone's one line for a sent campaign: "43% open rate · 8% click rate", or "1,180 delivered"
 * where nobody counts them. In a narrow row it breaks between the two rates, never inside one.
 */
export function resultsWords(r: CampaignResults | null): string {
  const opens = openRateWords(r);
  return r !== null && clicksCounted(r)
    ? `${opens} · ${shareWords(r.clicked, r.delivered)}\u00a0click\u00a0rate`
    : opens;
}

/** The one figure to tell a campaign by where there's no room for both. */
export function openRateWords(r: CampaignResults | null): string {
  if (r === null) return "No results yet";
  if (!clicksCounted(r)) return `${count(r.delivered)} delivered`;
  return `${shareWords(r.opened, r.delivered)}\u00a0open\u00a0rate`;
}

export interface OverviewFigure {
  label: string;
  /** Null: nobody has counted yet, and `line` says why. */
  value: string | null;
  line: string;
}

/** The Overview's four numbers. The dollars only when the door gave them. */
export function overviewFigures(
  o: Pick<
    MarketingOverview,
    | "people"
    | "joined30"
    | "delivered30"
    | "clicked30"
    | "campaigns30"
    | "bookedWithCodes30"
    | "bookedCents30"
  >
): OverviewFigure[] {
  const sent = o.campaigns30 > 0;
  const counted = (n: number | null) => (!sent ? "0" : n === null ? null : count(n));
  const waiting = "Results arrive within the hour";
  const booked = o.bookedWithCodes30;
  return [
    {
      label: "Subscribers",
      value: count(o.people),
      line: `${count(o.joined30)} new in 30 days`,
    },
    {
      label: "Emails delivered",
      value: counted(o.delivered30),
      line: !sent
        ? "No campaigns in 30 days"
        : o.delivered30 === null
          ? waiting
          : `${plural(o.campaigns30, "campaign")} in 30 days`,
    },
    {
      label: "Clicks",
      value: counted(o.clicked30),
      line: !sent
        ? "No campaigns in 30 days"
        : o.delivered30 === null
          ? waiting
          : o.clicked30 === null
            ? "Click tracking is off in Resend"
            : `${shareWords(o.clicked30, o.delivered30)} click rate`,
    },
    {
      label: "Bookings with a code",
      value: count(booked),
      line:
        o.bookedCents30 !== null && booked > 0
          ? `${formatCents(o.bookedCents30, { showZeroCents: false })} in 30 days`
          : "Last 30 days",
    },
  ];
}

/** When a campaign on the calendar goes: "10:00 AM ET". A draft only has the day it's planned for. */
export function campaignFact(c: Pick<CalendarCampaign, "at">): string {
  return c.at ? `${timeWords(c.at, TEAM_TIMEZONE)} ET` : "Planned, not scheduled";
}

/** An offer's dates on the calendar, as the Offers list has them: "Dec 18–Jan 4", "From Dec 18". */
export function offerFact(o: Pick<CalendarOffer, "from" | "to">, now: Date): string {
  const endsAt = o.to === null ? null : offerEndsAt(o.to);
  return datesWords({ startsAt: offerStartsAt(o.from), endsAt }, now);
}
