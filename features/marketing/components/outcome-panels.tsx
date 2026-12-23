import type { ReactNode } from "react";
import type { CampaignSender } from "@/features/marketing/domain/campaign-words";
import type {
  Campaign,
  CampaignBookings,
  CampaignResults,
} from "@/features/marketing/marketing.types";
import { GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { KeyValueList, KeyValueRow } from "@/shared/components/blocks/key-value";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import {
  bookingsWords,
  deliverabilityRows,
  deliverabilityWarning,
  outcomeFigures,
  outcomeNotes,
  scheduledFigures,
  type CampaignFigure,
} from "./campaign-outcome";
import { RateBar } from "./rate";
import { campaignTime, teamTime } from "./screen-words";

/** The panels of a campaign that's scheduled or sent. */

/** Figures side by side, split by hairlines: four are two by two on a phone. */
function FigureStrip({ figures, notes = [] }: { figures: CampaignFigure[]; notes?: string[] }) {
  return (
    <GlassPanel flush>
      <dl className={cn("grid grid-cols-2", figures.length > 2 && "md:grid-cols-4")}>
        {figures.map(({ label, value, line, percent }) => (
          <GlassFigure
            key={label}
            label={label}
            value={
              <span
                className={cn("text-2xl tracking-tight", value === null && "text-muted-foreground")}
              >
                {value ?? "—"}
              </span>
            }
            line={
              <>
                {line}
                {percent === undefined ? null : (
                  <span className="mt-3 mb-1 block">
                    <RateBar percent={percent} />
                  </span>
                )}
              </>
            }
            className="border-glass-border even:border-l max-md:nth-[n+3]:border-t md:not-first:border-l"
          />
        ))}
      </dl>
      {notes.length > 0 ? (
        <p className="border-t border-glass-border px-5 py-3 text-xs text-pretty text-muted-foreground">
          {notes.join(" ")}
        </p>
      ) : null}
    </GlassPanel>
  );
}

/** When a scheduled one goes, and to about how many. */
export function ScheduleFigures({ campaign, now }: { campaign: Campaign; now: Date }) {
  return <FigureStrip figures={scheduledFigures(campaign, now)} />;
}

/** What came of a sent one: delivered, open rate, click rate and bookings. */
export function OutcomeFigures({
  campaign,
  bookings,
  now,
}: {
  campaign: Campaign;
  bookings: CampaignBookings | null;
  now: Date;
}) {
  return (
    <FigureStrip
      figures={outcomeFigures(campaign, bookings, now)}
      notes={outcomeNotes(campaign, bookings, now)}
    />
  );
}

/** High spam complaints or bounces, before anything else on the page: what to do about them. */
export function DeliverabilityNotice({ results }: { results: CampaignResults }) {
  const warning = deliverabilityWarning(results);
  if (warning === null) return null;
  return (
    <Notice tone="warning" title={warning.title}>
      <div className="mt-1 flex flex-col gap-1 text-sm">
        {warning.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </Notice>
  );
}

/** Whether mail services will keep delivering KOS's email: each count, its share, and how it stands. */
export function DeliverabilityPanel({ results }: { results: CampaignResults }) {
  return (
    <GlassPanel title="Deliverability" flush>
      <table className="w-full border-t border-glass-border text-sm">
        <thead className="sr-only">
          <tr>
            <th>Measure</th>
            <th>Recipients</th>
            <th>Share</th>
            <th>Level</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-glass-border">
          {deliverabilityRows(results).map(({ label, count, share, high }) => (
            <tr key={label}>
              <th scope="row" className="py-3 pl-5 text-left font-normal">
                {label}
              </th>
              <td className="py-3 pl-3 text-right font-semibold tabular-nums">{count}</td>
              <td className="w-16 py-3 pl-3 text-right text-muted-foreground tabular-nums">
                {share}
              </td>
              <td className="w-28 py-3 pr-5 pl-3 text-right">
                <Badge tone={high ? "warning" : "success"}>{high ? "High" : "Normal"}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </GlassPanel>
  );
}

/** The facts of one that's scheduled or sent: those the page's figures don't already say. */
export function DetailsPanel({
  campaign: c,
  audience,
  sentBy,
  bookings,
  now,
}: {
  campaign: Campaign;
  /** The list's name. */
  audience: string;
  /** Who sent or scheduled it (the history log). */
  sentBy: CampaignSender | null;
  bookings: CampaignBookings | null;
  now: Date;
}) {
  const sent = c.status === "SENT";
  // One the email service never confirmed has no figures: its time and its bookings are here.
  const figures = c.resendBroadcastId !== null;
  const at = campaignTime(c);
  const rows: [label: string, value: ReactNode][] = [
    ["Audience", audience],
    [sent ? "Sent" : "Scheduled for", (sent || !figures) && at ? teamTime(at, now) : null],
    [
      "Offer",
      c.offer ? (
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          <Badge tone="offer">{c.offer.code}</Badge>
          {c.offer.gives}
        </span>
      ) : null,
    ],
    ["Bookings", bookings && !figures ? bookingsWords(bookings) : null],
    [sent ? "Sent by" : "Scheduled by", sentBy?.name?.trim()],
    ["Scheduled on", sentBy && !sent ? teamTime(sentBy.at, now) : null],
    ["Last updated", c.results && teamTime(c.results.at, now)],
  ];
  return (
    <GlassPanel title="Details">
      <KeyValueList className="*:text-sm [&_dt]:shrink-0 [&_dt]:text-muted-foreground">
        {rows.map(([label, value]) =>
          value ? <KeyValueRow key={label} label={label} value={value} /> : null
        )}
      </KeyValueList>
    </GlassPanel>
  );
}
