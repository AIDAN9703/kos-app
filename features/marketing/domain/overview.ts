import { plural } from "@/shared/lib/utils/plural";
import type { CampaignListItem, MarketingOverview, MarketingProblem } from "../marketing.types";
import { campaignHealth, clicksCounted, smallShareWords } from "./campaign-results";
import { campaignLabel, failedSendWords } from "./campaign-words";

/** What Marketing's Overview says of the campaigns. Pure. */

const RECENT = 5;
const DRAFTS = 3;

/** The drafts planned for a day first, the soonest on top; then the last one changed. */
function plannedFirst(a: CampaignListItem, b: CampaignListItem): number {
  if (a.plannedFor !== b.plannedFor) {
    if (a.plannedFor === null) return 1;
    if (b.plannedFor === null) return -1;
    return a.plannedFor < b.plannedFor ? -1 : 1;
  }
  return b.updatedAt.getTime() - a.updatedAt.getTime();
}

/** For the live offers: the one that stops first on top, those with no last day at the end. */
export function endsFirst(a: { endsAt: Date | null }, b: { endsAt: Date | null }): number {
  return (a.endsAt?.getTime() ?? Infinity) - (b.endsAt?.getTime() ?? Infinity) || 0;
}

/** The campaigns' part of the Overview, from all of them. `since`: 30 days ago. */
export function campaignsOverview(
  campaigns: readonly CampaignListItem[],
  { since, now }: { since: Date; now: Date }
): Pick<
  MarketingOverview,
  "delivered30" | "clicked30" | "campaigns30" | "next" | "recent" | "drafts"
> & {
  sent: boolean;
  notSent: MarketingProblem[];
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
    drafts: campaigns
      .filter((c) => c.status === "DRAFT")
      .sort(plannedFirst)
      .slice(0, DRAFTS),
    sent: sent.length > 0 || scheduled.length > 0,
    notSent: campaigns.flatMap((c) =>
      c.failedSend === null
        ? []
        : {
            kind: "not-sent" as const,
            message: `“${campaignLabel(c)}” wasn't sent. ${failedSendWords(c.failedSend)}`,
            campaignId: c.id,
          }
    ),
    spam: lately.flatMap((c) => {
      if (c.results === null || campaignHealth(c.results).spam === "FINE") return [];
      const { complained, delivered } = c.results;
      const n = (count: number) => count.toLocaleString("en-US");
      // Resend can count the complaints before the deliveries.
      const marked =
        delivered > 0
          ? `${n(complained)} of ${n(delivered)} recipients (${smallShareWords(complained, delivered)})`
          : plural(complained, "recipient");
      return {
        kind: "spam" as const,
        message: `“${campaignLabel(c)}” has a high spam rate: ${marked} marked it as spam. Review its audience before sending another campaign.`,
        campaignId: c.id,
      };
    }),
  };
}

/** The mailing address every email has to show is missing: nothing can go out. */
export function addressProblem(mailingAddress: string | null, canAdd: boolean): MarketingProblem[] {
  if (mailingAddress?.trim()) return [];
  const fix = canAdd ? "" : " A super admin can add it.";
  return [
    {
      kind: "address",
      message: `Add a mailing address to send campaigns. US law requires one in every marketing email.${fix}`,
    },
  ];
}

/** Changes the hourly sync couldn't tell the email service about. `failed`: its last run went wrong. */
export function syncProblem(waiting: number, failed: boolean): MarketingProblem[] {
  if (waiting === 0 || !failed) return [];
  const changes =
    waiting === 1
      ? "1 mailing list change hasn't"
      : `${waiting.toLocaleString("en-US")} mailing list changes haven't`;
  return [{ kind: "sync", message: `${changes} synced with Resend, the email service.`, waiting }];
}
