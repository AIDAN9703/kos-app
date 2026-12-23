import { bookByDay, dealWords } from "@/features/offers/domain/offer-rules";
import type { OfferListItem } from "@/features/offers/offer.types";
import {
  addDays,
  diffDays,
  localDate,
  middayUtc,
  monthDays,
  TEAM_TIMEZONE,
  type LocalDate,
  type LocalMonth,
} from "@/shared/domain/local-time";
import type { CalendarCampaign, CampaignListItem, MarketingCalendar } from "../marketing.types";
import { campaignLabel } from "./campaign-words";

/** Marketing's calendar, one month on the team's clock. Pure. */

type Dated = Pick<
  CampaignListItem,
  "id" | "name" | "subject" | "status" | "plannedFor" | "scheduledAt" | "sentAt"
>;

/** The days a month's page shows: whole weeks, Sunday first, so some of the months around it. */
export function calendarDays(month: LocalMonth): LocalDate[] {
  const { first, next } = monthDays(month);
  const before = middayUtc(first).getUTCDay();
  const weeks = Math.ceil((before + diffDays(next, first)) / 7);
  return Array.from({ length: weeks * 7 }, (_, i) => addDays(first, i - before));
}

/** A campaign on its day: when it went, when it goes, or the day a draft is planned for. */
function onItsDay(c: Dated): CalendarCampaign | null {
  const at = c.status === "SENT" ? c.sentAt : c.status === "SCHEDULED" ? c.scheduledAt : null;
  const day = c.status === "DRAFT" ? c.plannedFor : at && localDate(at, TEAM_TIMEZONE);
  return day ? { id: c.id, label: campaignLabel(c), status: c.status, day, at } : null;
}

/**
 * The month's page: its campaigns by day then time (a planned day has none, so it comes first),
 * and every offer with a day on it. One that was turned off has no days left to show.
 */
export function calendarOf(
  month: LocalMonth,
  campaigns: readonly Dated[],
  offers: readonly Pick<
    OfferListItem,
    "id" | "code" | "percentBps" | "amountCents" | "startsAt" | "endsAt" | "status"
  >[]
): MarketingCalendar {
  const days = calendarDays(month);
  const [first, last] = [days[0], days[days.length - 1]];
  const inOrder = (c: CalendarCampaign) => `${c.day} ${c.at?.toISOString() ?? ""}`;
  return {
    month,
    campaigns: campaigns
      .flatMap((c) => onItsDay(c) ?? [])
      .filter((c) => c.day >= first && c.day <= last)
      .sort((a, b) => inOrder(a).localeCompare(inOrder(b))),
    offers: offers
      .filter((o) => o.status !== "TURNED_OFF")
      .map((o) => ({
        id: o.id,
        code: o.code,
        discount: dealWords(o),
        from: localDate(o.startsAt, TEAM_TIMEZONE),
        to: o.endsAt && bookByDay(o.endsAt),
        status: o.status,
      }))
      .filter((o) => o.from <= last && (o.to === null || o.to >= first))
      .sort((a, b) => a.from.localeCompare(b.from)),
  };
}
