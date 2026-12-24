"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import type { CampaignStarter } from "@/features/marketing/domain/starters";
import {
  createCampaign,
  duplicateCampaign,
  planCampaign,
} from "@/features/marketing/marketing.actions";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import type { LocalDate } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { CampaignPicture } from "../campaign-picture";
import { ResultRate } from "../rate";
import {
  CAMPAIGNS_PATH,
  ideaStudioPath,
  openRateWords,
  WELCOME_PATH,
  whenWords,
} from "./suite-words";
import { TemplateSketch } from "./template-sketch";

const TEMPLATES: { starter: CampaignStarter; title: string; line: string }[] = [
  { starter: "HOLIDAY", title: "Holiday offer", line: "Seasonal message with a promo code" },
  { starter: "NEW_BOAT", title: "New boat", line: "Announce an addition to the fleet" },
  { starter: "BLANK", title: "Blank email", line: "Start with an empty layout" },
];

const CARD =
  "flex h-full w-full items-center gap-4 rounded-card bg-glass-inset p-3 text-left ring-1 ring-glass-border transition-colors outline-none ring-inset hover:bg-glass-strong focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none";

function CardWords({ title, line, aside }: { title: string; line: string; aside?: ReactNode }) {
  return (
    <span className="min-w-0">
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-sm font-semibold">{title}</span>
        {aside}
      </span>
      <span className="mt-0.5 block text-xs text-pretty text-muted-foreground">{line}</span>
    </span>
  );
}

/**
 * New campaign: a template, or a past campaign to duplicate. A press makes the draft and opens
 * it, on the day and with the offer the page was opened for. The draft has its own offer
 * section, so nothing is asked here. Idea Studio opens for the same day and offer.
 */
export function StartCampaign({
  day,
  offerId,
  holidayOfferId,
  sent,
  problem,
  now,
}: {
  day: LocalDate | null;
  /** The one the page was opened for (an offer's "New campaign"): it goes in whatever is picked. */
  offerId: string | null;
  /** What Holiday offer takes on its own: the one offer anyone can use. The draft asks for it else. */
  holidayOfferId: string | null;
  /** The last campaigns that went out. */
  sent: CampaignListItem[];
  /** What's wrong before anything is pressed. */
  problem: string | null;
  now: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  /** What was pressed and is opening: a template, or the campaign being duplicated. */
  const [opening, setOpening] = useState<string | null>(null);
  const [failure, setFailure] = useState(problem);
  const busy = opening !== null;

  function failed(error: string | undefined) {
    setOpening(null);
    setFailure(error ?? "Couldn't reach the server. Try again.");
  }

  async function start(starter: CampaignStarter) {
    setFailure(null);
    setOpening(starter);
    const result = await createCampaign({
      starter,
      offerId: offerId ?? (starter === "HOLIDAY" ? holidayOfferId : null),
      plannedFor: day,
    }).catch(() => null);
    if (!result?.success || !result.data) return failed(result?.error);
    router.push(`${CAMPAIGNS_PATH}/${result.data.id}`);
  }

  async function duplicate(id: string) {
    setFailure(null);
    setOpening(id);
    const result = await duplicateCampaign(id).catch(() => null);
    if (!result?.success || !result.data) return failed(result?.error);
    const campaignId = result.data.id;
    if (day !== null) {
      const planned = await planCampaign({ campaignId, day }).catch(() => null);
      if (!planned?.success) {
        toast({
          title: "Campaign duplicated without a date",
          description: "Select a date in the draft.",
        });
      }
    }
    router.push(`${CAMPAIGNS_PATH}/${campaignId}`);
  }

  return (
    <div className="flex flex-col gap-5">
      {failure ? (
        <Notice tone="warning" role="alert" className="text-sm">
          {failure}
        </Notice>
      ) : null}
      <GlassPanel title="Templates">
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {TEMPLATES.map(({ starter, title, line }) => (
            <li key={starter}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void start(starter)}
                className={cn(CARD, busy && opening !== starter && "opacity-60")}
              >
                <TemplateSketch of={starter} />
                <CardWords title={title} line={opening === starter ? "Creating draft…" : line} />
              </button>
            </li>
          ))}
          <li>
            <Link
              href={ideaStudioPath({
                kind: "EMAIL",
                ...(day && { date: day }),
                ...(offerId && { offer: offerId }),
              })}
              className={cn(CARD, busy && "opacity-60")}
            >
              <TemplateSketch of="IDEAS" />
              <CardWords title="Idea Studio" line="Generate an email from a brief" />
            </Link>
          </li>
          <li>
            <Link href={WELCOME_PATH} className={cn(CARD, busy && "opacity-60")}>
              <TemplateSketch of="WELCOME" />
              <CardWords
                title="Welcome email"
                line="Sent to new subscribers"
                aside={<Badge>Automated</Badge>}
              />
            </Link>
          </li>
        </ul>
      </GlassPanel>
      {sent.length > 0 ? (
        <GlassPanel title="Duplicate a past campaign" flush>
          <PastCampaigns campaigns={sent} now={now} opening={opening} onDuplicate={duplicate} />
        </GlassPanel>
      ) : null}
    </div>
  );
}

const HEAD = "px-3 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-5 last:pr-5";
const CELL = "px-3 py-3 align-middle text-sm first:pl-5 last:pr-5";

/** The last campaigns that went out, with what came of each, to pick one worth sending again. */
function PastCampaigns({
  campaigns,
  now,
  opening,
  onDuplicate,
}: {
  campaigns: CampaignListItem[];
  now: Date;
  opening: string | null;
  onDuplicate: (id: string) => Promise<void>;
}) {
  return (
    <table className="w-full border-t border-glass-border">
      <thead className="bg-glass-inset max-md:sr-only">
        <tr>
          <th className={HEAD}>Campaign</th>
          <th className={HEAD}>Sent</th>
          <th className={HEAD}>Open rate</th>
          <th className={HEAD}>Click rate</th>
          <th className={HEAD}>
            <span className="sr-only">Duplicate</span>
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-glass-border md:border-t md:border-glass-border">
        {campaigns.map((c) => {
          const label = campaignLabel(c);
          return (
            <tr key={c.id}>
              <td className={CELL}>
                <div className="flex items-center gap-3">
                  <CampaignPicture url={c.imageUrl} />
                  <div className="min-w-0">
                    <p className="line-clamp-2 font-semibold wrap-anywhere">{label}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground md:hidden">
                      {`Sent ${whenWords(c, now)}`}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold md:hidden">
                      {openRateWords(c.results)}
                    </p>
                  </div>
                </div>
              </td>
              <td className={cn(CELL, "whitespace-nowrap max-md:hidden")}>{whenWords(c, now)}</td>
              {(["opened", "clicked"] as const).map((did) => (
                <td key={did} className={cn(CELL, "max-md:hidden")}>
                  <ResultRate results={c.results} of={did} />
                </td>
              ))}
              <td className={cn(CELL, "text-right")}>
                <Button
                  type="button"
                  variant="glass"
                  size="pill-sm"
                  aria-label={`Duplicate ${label}`}
                  disabled={opening !== null}
                  onClick={() => void onDuplicate(c.id)}
                >
                  {opening === c.id ? "Duplicating…" : "Duplicate"}
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
