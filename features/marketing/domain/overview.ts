import type { CampaignListItem, MarketingOverview, MarketingProblem } from "../marketing.types";
import { campaignHealth, clicksCounted } from "./campaign-results";
import { campaignLabel } from "./campaign-words";

/** What Marketing's Overview says of the campaigns. Pure. */

const RECENT = 5;

/** The campaigns' part of the Overview, from all of them. `since`: 30 days ago. */
export function campaignsOverview(
  campaigns: readonly CampaignListItem[],
  { since, now }: { since: Date; now: Date }
): Pick<MarketingOverview, "delivered30" | "clicked30" | "campaigns30" | "next" | "recent"> & {
  sent: boolean;
  spam: MarketingProblem[];
} {
  const time = (at: Date | null) => at?.getTime() ?? 0;
  const sent = campaigns
    .filter((c) => c.status === "SENT")
    .sort((a, b) => time(b.sentAt) - time(a.sentAt));
  const scheduled = campaigns
    .filter((c) => c.status === "SCHEDULED")
    .sort((a, b) => time(a.scheduledAt) - time(b.scheduledAt));
  const lately = sent.filter((c) => c.sentAt !== null && c.sentAt >= since);
  const counted = lately.flatMap((c) => c.results ?? []);
  const sum = (key: "delivered" | "opened" | "clicked") =>
    counted.reduce((total, r) => total + r[key], 0);
  // Whether anyone counts clicks is asked of the 30 days together: one small campaign can't tell.
  const all = { delivered: sum("delivered"), opened: sum("opened"), clicked: sum("clicked") };
  return {
    delivered30: counted.length > 0 ? all.delivered : null,
    clicked30: counted.length > 0 && clicksCounted(all) ? all.clicked : null,
    campaigns30: lately.length,
    // One whose time has passed is going out, until the hourly job marks it sent. One Resend never
    // confirmed is never marked, so it would stay here for good.
    next:
      scheduled.find((c) => c.resendBroadcastId !== null || time(c.scheduledAt) > now.getTime()) ??
      null,
    recent: sent.slice(0, RECENT),
    sent: sent.length > 0 || scheduled.length > 0,
    spam: lately.flatMap((c) => {
      if (c.results === null || campaignHealth(c.results).spam === "FINE") return [];
      const { complained, delivered } = c.results;
      const n = (count: number) => count.toLocaleString("en-US");
      return {
        kind: "spam" as const,
        message: `${n(complained)} of the ${n(delivered)} people who got “${campaignLabel(c)}” marked it as spam. That's too many: check who it went to before you send another.`,
        campaignId: c.id,
      };
    }),
  };
}

/** The mailing address every email has to show is missing: nothing can go out. */
export function addressProblem(mailingAddress: string | null, canAdd: boolean): MarketingProblem[] {
  if (mailingAddress?.trim()) return [];
  const fix = canAdd ? "Add it to start sending." : "A super admin has to add it.";
  return [
    {
      kind: "address",
      message: `No email can go out yet. Every marketing email has to show the company's mailing address. ${fix}`,
    },
  ];
}

/** Changes the hourly sync couldn't tell the email service about. `failed`: its last run went wrong. */
export function syncProblem(waiting: number, failed: boolean): MarketingProblem[] {
  if (waiting === 0 || !failed) return [];
  const changes =
    waiting === 1
      ? "1 change to the mailing list hasn't"
      : `${waiting.toLocaleString("en-US")} changes to the mailing list haven't`;
  return [
    { kind: "sync", message: `${changes} reached our email service. Press Sync now.`, waiting },
  ];
}
