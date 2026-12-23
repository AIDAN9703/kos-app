import { clicksCounted } from "@/features/marketing/domain/campaign-results";
import { listLabel } from "@/features/marketing/domain/lists";
import type {
  CalendarCampaign,
  CalendarOffer,
  CampaignListItem,
  CampaignResults,
  MarketingOverview,
} from "@/features/marketing/marketing.types";
import { TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import { localDayWords, timeWords } from "@/shared/domain/when-words";
import { plural } from "@/shared/lib/utils/plural";
import { formatCents } from "@/shared/money/cents";
import { people, teamDay, teamTime } from "../screen-words";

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
    return c.plannedFor ? `Planned for ${localDayWords(c.plannedFor, now)}` : "No day yet";
  }
  if (c.status === "SCHEDULED") return c.scheduledAt ? teamTime(c.scheduledAt, now) : "";
  const at = c.sentAt ?? c.scheduledAt;
  return at ? teamDay(at, now) : "";
}

/** Who gets it: "Everyone", and how many once it's sent or scheduled: "Everyone · 1,204 people". */
export function whoGetsIt(c: Pick<CampaignListItem, "audience" | "recipientCount">): string {
  const list = listLabel(c.audience);
  return c.recipientCount === null ? list : `${list} · ${people(c.recipientCount)}`;
}

/** "1,180 delivered · 96 clicked"; the clicks only where they're counted. */
export function resultsWords(r: CampaignResults): string {
  const delivered = `${count(r.delivered)} delivered`;
  return clicksCounted(r) ? `${delivered} · ${count(r.clicked)} clicked` : delivered;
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
  const nothingSent = "Nothing sent in 30 days";
  const waiting = "It shows within the hour";
  const booked = o.bookedWithCodes30;
  return [
    {
      label: "People we can email",
      value: count(o.people),
      line: o.joined30 > 0 ? `${count(o.joined30)} joined in 30 days` : "Nobody new in 30 days",
    },
    {
      label: "Emails delivered",
      value: counted(o.delivered30),
      line: !sent
        ? nothingSent
        : o.delivered30 === null
          ? waiting
          : `From ${plural(o.campaigns30, "campaign")} in 30 days`,
    },
    {
      label: "Clicked a link",
      value: counted(o.clicked30),
      line: !sent
        ? nothingSent
        : o.delivered30 === null
          ? waiting
          : o.clicked30 === null
            ? "Our email service isn't counting clicks yet"
            : "In 30 days",
    },
    {
      label: "Booked with a code",
      value: `${count(booked)} ${booked === 1 ? "trip" : "trips"}`,
      line:
        o.bookedCents30 !== null && booked > 0
          ? `${formatCents(o.bookedCents30, { showZeroCents: false })} in 30 days`
          : "In 30 days",
    },
  ];
}

/** A campaign on the calendar, in one line. */
export function campaignFact(c: Pick<CalendarCampaign, "status" | "at">): string {
  if (c.status === "DRAFT") return "Only a plan. It won't go out until you review and send it.";
  const time = c.at ? ` at ${timeWords(c.at, TEAM_TIMEZONE)} ET` : "";
  return c.status === "SCHEDULED" ? `Goes out${time}` : `Went out${time}`;
}

/** An offer on the calendar, in one line: "Works from Fri, Dec 18 to Mon, Jan 4". */
export function offerFact(o: CalendarOffer, today: LocalDate, now: Date): string {
  const day = (d: LocalDate) => localDayWords(d, now);
  if (o.to !== null && o.to < today) return `Worked from ${day(o.from)} to ${day(o.to)}`;
  if (!o.live && o.from <= today) return "Used up";
  return `Works from ${day(o.from)}${o.to === null ? ", with no last day" : ` to ${day(o.to)}`}`;
}
