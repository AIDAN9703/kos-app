import { clicksCounted, shareWords } from "@/features/marketing/domain/campaign-results";
import { channelWords, FORMAT_LABEL } from "@/features/marketing/domain/social-posts";
import type {
  CalendarCampaign,
  CalendarOffer,
  CampaignListItem,
  CampaignResults,
  SocialPost,
} from "@/features/marketing/marketing.types";
import type { IdeaKind } from "@/features/marketing/studio.validation";
import { datesWords } from "@/features/offers/components/admin/offer-words";
import { offerEndsAt, offerStartsAt } from "@/features/offers/domain/offer-rules";
import { atLocalMinutes, TEAM_TIMEZONE, type LocalDate } from "@/shared/domain/local-time";
import { localDayWords, timeWords } from "@/shared/domain/when-words";
import { teamDay, teamTime } from "../screen-words";

/** What the Calendar and the Campaigns list say. Pure: the page passes `now`. */

export const CAMPAIGNS_PATH = "/admin/marketing/campaigns";
export const CALENDAR_PATH = "/admin/marketing/calendar";
export const WELCOME_PATH = "/admin/marketing/welcome";
export const MAILING_LIST_PATH = "/admin/marketing/mailing-list";

/** The page that starts a campaign, for a day or with an offer. */
export function newCampaignPath(with_: { day?: LocalDate; offer?: string } = {}): string {
  const query = new URLSearchParams(with_).toString();
  return `${CAMPAIGNS_PATH}/new${query ? `?${query}` : ""}`;
}

/** Idea Studio, its brief started for a day, a kind of content or an offer. */
export function ideaStudioPath(with_: {
  date?: LocalDate;
  kind?: IdeaKind;
  offer?: string;
}): string {
  return `/admin/marketing/ideas?${new URLSearchParams(with_)}`;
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

/** When a campaign on the calendar goes: "10:00 AM ET". A draft only has the day it's planned for. */
export function campaignFact(c: Pick<CalendarCampaign, "at">): string {
  return c.at ? `${timeWords(c.at, TEAM_TIMEZONE)} ET` : "Planned, not scheduled";
}

/** "10:00 AM" on the team's clock, or null for a post with no time. */
export function postTime(p: Pick<SocialPost, "day" | "minutes">): string | null {
  if (p.minutes === null) return null;
  return timeWords(atLocalMinutes(p.day, p.minutes, TEAM_TIMEZONE), TEAM_TIMEZONE);
}

/** A post's time, format and channels: "10:00 AM ET · Reel · Instagram, TikTok". */
export function postFact(p: Pick<SocialPost, "day" | "minutes" | "format" | "channels">): string {
  const time = postTime(p);
  return [time && `${time} ET`, p.format && FORMAT_LABEL[p.format], channelWords(p.channels)]
    .filter(Boolean)
    .join(" · ");
}

/** An offer's dates on the calendar, as the Offers list has them: "Dec 18–Jan 4", "From Dec 18". */
export function offerFact(o: Pick<CalendarOffer, "from" | "to">, now: Date): string {
  const endsAt = o.to === null ? null : offerEndsAt(o.to);
  return datesWords({ startsAt: offerStartsAt(o.from), endsAt }, now);
}
