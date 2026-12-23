import { campaignHealth, type Health } from "@/features/marketing/domain/campaign-results";
import type { Campaign, CampaignBookings } from "@/features/marketing/marketing.types";
import { GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import { outcomeBars, outcomeNotes, outcomeSentence } from "./campaign-outcome";
import { teamTime } from "./screen-words";

/** The panels of a campaign that's scheduled or sent. */

/** What came of it: one large sentence, then how many it reached at each step, once it's sent. */
export function OutcomePanel({
  campaign,
  bookings,
  now,
}: {
  campaign: Campaign;
  bookings: CampaignBookings | null;
  now: Date;
}) {
  const { results } = campaign;
  const bars = campaign.status === "SENT" ? outcomeBars(campaign, bookings, now) : [];
  return (
    <GlassPanel>
      <p className="text-heading font-semibold text-balance wrap-anywhere">
        {outcomeSentence(campaign, bookings, now)}
      </p>
      {bars.length > 0 ? (
        <>
          <dl className="flex flex-col gap-4">
            {bars.map((bar) => (
              <div key={bar.label}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-body">
                  <dt>{bar.label}</dt>
                  <dd className="font-semibold tabular-nums">{bar.words}</dd>
                </div>
                <div aria-hidden className="mt-1.5 h-3 overflow-hidden rounded-full bg-chart-muted">
                  {bar.percent > 0 ? (
                    <div
                      className={cn(
                        "h-full min-w-1.5 rounded-full motion-safe:animate-bar-grow-x",
                        bar.tone === "booked" ? "bg-chart-3" : "bg-chart-1"
                      )}
                      style={{ width: `${bar.percent}%` }}
                    />
                  ) : null}
                </div>
              </div>
            ))}
          </dl>
          <div className="flex flex-col gap-1.5 text-meta">
            {outcomeNotes(campaign, bookings).map((note) => (
              <p key={note}>{note}</p>
            ))}
            {results ? <p>Counted {teamTime(results.at, now)}.</p> : null}
          </div>
        </>
      ) : null}
    </GlassPanel>
  );
}

function HealthValue({ n, health }: { n: number; health: Health }) {
  return (
    <span className="flex items-center gap-2.5">
      {n.toLocaleString("en-US")}
      <Badge tone={health === "FINE" ? "success" : "warning"}>
        {health === "FINE" ? "Fine" : "Too many"}
      </Badge>
    </span>
  );
}

/** Whether mail services will keep letting KOS's email in, and what to do when they might not. */
export function HealthPanel({ campaign }: { campaign: Campaign }) {
  const r = campaign.results;
  if (r === null) {
    return (
      <GlassPanel title="Is this email healthy?">
        <p className="text-body">We&apos;ll know once the results are in.</p>
      </GlassPanel>
    );
  }
  const { bounced, spam } = campaignHealth(r);
  return (
    <GlassPanel title="Is this email healthy?">
      <p className="text-body">
        {spam === "TOO_MANY"
          ? "No. Too many people marked it as spam, so mail services may start hiding our email. Those people are off the list. Send less often, and only to people who know KOS."
          : bounced === "TOO_MANY"
            ? "No. Too many addresses don't work, so mail services may start hiding our email. The dead ones are off the list. Leave old lists out of the next one."
            : "Yes. Whoever unsubscribed or marked it as spam is off the list already."}
      </p>
      <KeyValueList>
        <KeyValueRow
          label="Addresses that don't work"
          value={<HealthValue n={r.bounced} health={bounced} />}
        />
        <KeyValueRow
          label="Marked as spam"
          value={<HealthValue n={r.complained} health={spam} />}
        />
        <KeyValueRow label="Unsubscribed" value={r.unsubscribed.toLocaleString("en-US")} />
      </KeyValueList>
    </GlassPanel>
  );
}
