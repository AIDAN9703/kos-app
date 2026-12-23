import type { CampaignResults } from "@/features/marketing/marketing.types";

/**
 * How a campaign's results read. Resend counts opens and clicks only once its sending domain has
 * tracking on, and until then says 0. Pure: the numbers are Resend's (campaign-results.flow.ts).
 */

/** From this many delivered, nobody opening or clicking means nobody is counting. */
const COUNTED_FROM = 20;

/** False: opens and clicks read "Not tracked", never 0%. */
export function clicksCounted(
  r: Pick<CampaignResults, "delivered" | "opened" | "clicked">
): boolean {
  return r.delivered < COUNTED_FROM || r.opened > 0 || r.clicked > 0;
}

/** "8%" of the people an email reached, or "under 1%" for a few out of many. */
export function shareWords(n: number, of: number): string {
  const percent = of > 0 ? (n / of) * 100 : 0;
  return percent > 0 && percent < 1 ? "under 1%" : `${Math.round(percent)}%`;
}

/** "1.2%", "0.08%": a share that already matters below 1% (bounced, reported as spam). */
export function smallShareWords(n: number, of: number): string {
  const percent = of > 0 ? (n / of) * 100 : 0;
  return `${Number(percent.toFixed(percent < 0.1 ? 2 : 1))}%`;
}

/** Past these, mail services start to treat KOS's email as junk. */
const MAX_BOUNCED = 0.04;
const MAX_SPAM = 0.0008;
/** Past this, the list is tiring of KOS's email: worth seeing, but no alarm. */
const MAX_UNSUBSCRIBED = 0.01;
/** In a small send one of these is already past the limit: that alone says nothing. */
const MIN_COUNT = 3;

export type Health = "FINE" | "TOO_MANY";

/** Deliverability: addresses that don't work, spam complaints, and people who left the list. */
export function campaignHealth(
  r: Pick<CampaignResults, "delivered" | "bounced" | "complained" | "unsubscribed">
): {
  bounced: Health;
  spam: Health;
  unsubscribed: Health;
} {
  const health = (tooMany: boolean): Health => (tooMany ? "TOO_MANY" : "FINE");
  return {
    bounced: health(r.bounced > MAX_BOUNCED * (r.delivered + r.bounced)),
    spam: health(r.complained >= MIN_COUNT && r.complained > MAX_SPAM * r.delivered),
    unsubscribed: health(
      r.unsubscribed >= MIN_COUNT && r.unsubscribed > MAX_UNSUBSCRIBED * r.delivered
    ),
  };
}
