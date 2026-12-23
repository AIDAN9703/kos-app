import type { CampaignResults } from "@/features/marketing/marketing.types";

/**
 * How a campaign's results read. Resend counts opens and clicks only once its sending domain has
 * tracking on, and until then says 0. Pure: the numbers are Resend's (campaign-results.flow.ts).
 */

/** From this many delivered, nobody opening or clicking means nobody is counting. */
const COUNTED_FROM = 20;

/** False: opens and clicks read "Not counted yet", never 0%. */
export function clicksCounted(
  r: Pick<CampaignResults, "delivered" | "opened" | "clicked">
): boolean {
  return r.delivered < COUNTED_FROM || r.opened > 0 || r.clicked > 0;
}

/** Past these, mail services start to treat KOS's email as junk. */
const MAX_BOUNCED = 0.04;
const MAX_SPAM = 0.0008;
/** In a small send one report is already past the limit: that alone is no alarm. */
const MIN_SPAM_REPORTS = 3;

export type Health = "FINE" | "TOO_MANY";

/** "Is this email healthy?": addresses that don't work, and people who marked it as spam. */
export function campaignHealth(r: Pick<CampaignResults, "delivered" | "bounced" | "complained">): {
  bounced: Health;
  spam: Health;
} {
  return {
    bounced: r.bounced > MAX_BOUNCED * (r.delivered + r.bounced) ? "TOO_MANY" : "FINE",
    spam:
      r.complained >= MIN_SPAM_REPORTS && r.complained > MAX_SPAM * r.delivered
        ? "TOO_MANY"
        : "FINE",
  };
}
