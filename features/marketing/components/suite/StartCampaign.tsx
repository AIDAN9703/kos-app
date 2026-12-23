"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CampaignStarter } from "@/features/marketing/domain/starters";
import {
  createCampaign,
  duplicateCampaign,
  planCampaign,
} from "@/features/marketing/marketing.actions";
import { GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Button } from "@/shared/components/ui/button";
import type { LocalDate } from "@/shared/domain/local-time";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { cn } from "@/shared/lib/utils/general-utils";
import { CAMPAIGNS_PATH, WELCOME_PATH } from "./suite-words";

const CHOICES: { starter: CampaignStarter; title: string; line: string }[] = [
  { starter: "HOLIDAY", title: "Holiday offer", line: "A code, and a reason to book now." },
  { starter: "NEW_BOAT", title: "New boat", line: "Show off a boat you just added." },
  { starter: "BLANK", title: "Start from scratch", line: "An empty email, all yours to write." },
];

const TILE =
  "flex min-h-28 flex-col justify-center gap-1 rounded-card bg-secondary px-5 py-4 text-left text-secondary-foreground transition-colors outline-none hover:bg-secondary-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none";

/** A campaign that went out, to copy. */
export interface CampaignToCopy {
  id: string;
  label: string;
  /** "Sent Wed, Oct 28 · 1,180 delivered · 96 clicked" */
  line: string;
}

/**
 * What do you want to send? A press makes the draft and opens it, on the day and with the offer
 * the page was opened for. The draft has its own offer step, so nothing is asked here.
 */
export function StartCampaign({
  day,
  offerId,
  holidayOfferId,
  sent,
  problem,
}: {
  day: LocalDate | null;
  /** The one the page was opened for ("Email this offer"): it goes in whatever is picked. */
  offerId: string | null;
  /** What Holiday offer takes on its own: the one offer anyone can use. The draft asks for it else. */
  holidayOfferId: string | null;
  sent: CampaignToCopy[];
  /** What's wrong before anything is pressed. */
  problem: string | null;
}) {
  const router = useRouter();
  const { toast } = useToast();
  /** What was pressed and is opening: a starter, or the campaign being copied. */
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

  async function copy(id: string) {
    setFailure(null);
    setOpening(id);
    const result = await duplicateCampaign(id).catch(() => null);
    if (!result?.success || !result.data) return failed(result?.error);
    const campaignId = result.data.id;
    if (day !== null) {
      const planned = await planCampaign({ campaignId, day }).catch(() => null);
      if (!planned?.success) {
        toast({ title: "Copied, but it has no day yet", description: "Pick its day in the copy." });
      }
    }
    router.push(`${CAMPAIGNS_PATH}/${campaignId}`);
  }

  return (
    <div className="flex flex-col gap-5">
      {failure ? <Notice tone="warning" role="alert" title={failure} /> : null}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {CHOICES.map(({ starter, title, line }) => (
          <li key={starter} className="grid">
            <button
              type="button"
              disabled={busy}
              onClick={() => void start(starter)}
              className={cn(TILE, busy && opening !== starter && "opacity-60")}
            >
              <span className="text-heading font-semibold">{title}</span>
              <span className="text-body">{opening === starter ? "Opening…" : line}</span>
            </button>
          </li>
        ))}
        <li className="grid">
          <Link href={WELCOME_PATH} className={cn(TILE, busy && "opacity-60")}>
            <span className="text-heading font-semibold">Welcome email</span>
            <span className="text-body">Goes out by itself after someone signs up.</span>
          </Link>
        </li>
      </ul>
      {sent.length > 0 ? (
        <GlassPanel title="Or copy one you've sent" flush>
          <ul className="divide-y divide-glass-border border-t border-glass-border">
            {sent.map(({ id, label, line }) => (
              <li key={id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="line-clamp-2 text-body font-semibold wrap-anywhere">{label}</p>
                  <p className="text-meta">{line}</p>
                </div>
                <Button
                  type="button"
                  variant="glass"
                  size="pill-sm"
                  aria-label={`Copy ${label}`}
                  disabled={busy}
                  onClick={() => void copy(id)}
                >
                  {opening === id ? "Copying…" : "Copy"}
                </Button>
              </li>
            ))}
          </ul>
        </GlassPanel>
      ) : null}
    </div>
  );
}
