import { bookByDay } from "@/features/offers/domain/offer-rules";
import type { OfferListItem } from "@/features/offers/offer.types";
import { localDate, monthOf, TEAM_TIMEZONE, type LocalMonth } from "@/shared/domain/local-time";
import type { CalendarCampaign, CampaignListItem, MarketingCalendar } from "../marketing.types";
import { campaignLabel } from "./campaign-words";

/** Marketing's calendar, one month on the team's clock. Pure. */

type Dated = Pick<
  CampaignListItem,
  "id" | "name" | "subject" | "status" | "plannedFor" | "scheduledAt" | "sentAt"
>;

/** A campaign on its day: when it went, when it goes, or the day a draft is planned for. */
function onItsDay(c: Dated): CalendarCampaign | null {
  const at = c.status === "SENT" ? c.sentAt : c.status === "SCHEDULED" ? c.scheduledAt : null;
  const day = c.status === "DRAFT" ? c.plannedFor : at && localDate(at, TEAM_TIMEZONE);
  return day ? { id: c.id, label: campaignLabel(c), status: c.status, day, at } : null;
}

/**
 * The month: its campaigns by day then time (a planned day has none, so it comes first), and every
 * offer with a day in it. One that was turned off has no days left to show.
 */
export function calendarOf(
  month: LocalMonth,
  campaigns: readonly Dated[],
  offers: readonly Pick<OfferListItem, "id" | "code" | "startsAt" | "endsAt" | "status">[]
): MarketingCalendar {
  const inOrder = (c: CalendarCampaign) => `${c.day} ${c.at?.toISOString() ?? ""}`;
  return {
    month,
    campaigns: campaigns
      .flatMap((c) => onItsDay(c) ?? [])
      .filter((c) => monthOf(c.day) === month)
      .sort((a, b) => inOrder(a).localeCompare(inOrder(b))),
    offers: offers
      .filter((o) => o.status !== "TURNED_OFF")
      .map((o) => ({
        id: o.id,
        code: o.code,
        from: localDate(o.startsAt, TEAM_TIMEZONE),
        to: o.endsAt && bookByDay(o.endsAt),
        live: o.status === "LIVE" || o.status === "COMING_UP",
      }))
      .filter((o) => monthOf(o.from) <= month && (o.to === null || monthOf(o.to) >= month))
      .sort((a, b) => a.from.localeCompare(b.from)),
    unplanned: campaigns
      .filter((c) => c.status === "DRAFT" && c.plannedFor === null)
      .map((c) => ({ id: c.id, label: campaignLabel(c) })),
  };
}
