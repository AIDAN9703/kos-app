"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { CampaignEmailOffer } from "@/features/marketing/lib/campaign-email";
import { campaignText, campaignTextState } from "@/features/marketing/domain/campaign-text";
import { cancelCampaignTexts } from "@/features/marketing/marketing.actions";
import type { Campaign, CampaignTextResults } from "@/features/marketing/marketing.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Badge, type BadgeTone } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { useToast } from "@/shared/lib/hooks/use-toast";
import { teamTime } from "./screen-words";
import { SmsBubble } from "./SmsBubble";

const STATES: Record<
  ReturnType<typeof campaignTextState>,
  { label: string; tone: BadgeTone }
> = {
  SCHEDULED: { label: "Scheduled", tone: "info" },
  SENDING: { label: "Sending", tone: "info" },
  SENT: { label: "Sent", tone: "success" },
  CANCELLED: { label: "Cancelled", tone: "neutral" },
  NOT_SENT: { label: "Not sent", tone: "neutral" },
};

const number = (n: number) => n.toLocaleString("en-US");

/** A scheduled or sent campaign's text: where it stands, what came of it, and the text itself. */
export function SentSms({
  campaign: c,
  results,
  offer,
  now,
}: {
  campaign: Campaign;
  results: CampaignTextResults;
  offer: CampaignEmailOffer | null;
  now: Date;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [cancelling, setCancelling] = useState(false);
  const state = campaignTextState(c, results.cancelled, now);
  const { label, tone } = STATES[state];
  // A scheduled campaign's own Cancel schedule stops its text too.
  const canCancel = c.status === "SENT" && (state === "SCHEDULED" || state === "SENDING");

  async function cancel() {
    setCancelling(true);
    const result = await cancelCampaignTexts(c.id).catch(() => null);
    setCancelling(false);
    toast(
      result?.success
        ? { title: result.message ?? "SMS cancelled" }
        : {
            title: "SMS not cancelled",
            description: result?.error ?? "Couldn't reach the server. Try again.",
            variant: "destructive",
          }
    );
    router.refresh();
  }

  const rows: [string, string | null][] = [
    ["Recipients", number(c.textRecipientCount ?? 0)],
    [state === "SCHEDULED" ? "Scheduled for" : "Started", c.textDueAt && teamTime(c.textDueAt, now)],
    ["Sent", results.sent > 0 ? number(results.sent) : null],
    ["Delivered", results.sent > 0 ? number(results.delivered) : null],
    ["Failed", results.failed > 0 ? number(results.failed) : null],
    ["Unsubscribed", results.sent > 0 ? number(results.unsubscribed) : null],
  ];
  return (
    <GlassPanel
      title="SMS"
      aside={
        <span className="flex items-center gap-3">
          {canCancel ? (
            <Button
              variant="glass"
              size="pill-sm"
              disabled={cancelling}
              onClick={() => void cancel()}
            >
              {cancelling ? "Cancelling…" : "Cancel SMS"}
            </Button>
          ) : null}
          <Badge tone={tone}>{label}</Badge>
        </span>
      }
    >
      <KeyValueList className="*:text-sm [&_dt]:shrink-0 [&_dt]:text-muted-foreground">
        {rows.map(([name, value]) =>
          value ? <KeyValueRow key={name} label={name} value={value} /> : null
        )}
      </KeyValueList>
      <SmsBubble text={campaignText(c.textBody, offer)} />
    </GlassPanel>
  );
}
