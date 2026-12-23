import type { ReactNode } from "react";
import Link from "next/link";
import { clicksCounted } from "@/features/marketing/domain/campaign-results";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import type {
  CampaignListItem,
  MarketingOverview,
  MarketingProblem,
} from "@/features/marketing/marketing.types";
import {
  dealFigure,
  daysWords,
  hurryWords,
  OFFERS_PATH,
  usedWords,
} from "@/features/offers/components/admin/offer-words";
import type { OfferListItem } from "@/features/offers/offer.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { cn } from "@/shared/lib/utils/general-utils";
import { plural } from "@/shared/lib/utils/plural";
import { AddAddressButton } from "../AddAddressButton";
import { CampaignPicture } from "../campaign-picture";
import { scheduleSentence } from "../campaign-outcome";
import { Rate } from "../rate";
import { SyncContactsButton } from "../SyncContactsButton";
import {
  CALENDAR_PATH,
  CAMPAIGNS_PATH,
  MAILING_LIST_PATH,
  newCampaignPath,
  overviewFigures,
  resultsWords,
  whenWords,
} from "./suite-words";

/** The panels of Marketing's Overview. */

/** A row that is one link, in a panel's list. */
const ROW =
  "flex items-center justify-between gap-4 px-5 py-3.5 transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** The button that fixes it, when this viewer can: the message says who else does. */
function problemFix(p: MarketingProblem, canAddAddress: boolean): ReactNode {
  if (p.kind === "address") return canAddAddress ? <AddAddressButton /> : null;
  if (p.kind === "sync") return <SyncContactsButton variant="warning" pending={p.waiting ?? 0} />;
  return (
    <Button asChild variant="warning" size="pill-sm">
      <Link href={`${CAMPAIGNS_PATH}/${p.campaignId}`}>View campaign</Link>
    </Button>
  );
}

/** What's wrong, all of it in the page's one amber block, each with its fix. */
export function OverviewProblems({
  problems,
  canAddAddress,
}: {
  problems: MarketingProblem[];
  canAddAddress: boolean;
}) {
  if (problems.length === 0) return null;
  return (
    <Notice tone="warning" title="Needs attention">
      <ul className="divide-y divide-border text-sm">
        {problems.map((p) => (
          <li
            // Not its words: they count what's left, and a new key would restart the sync halfway.
            key={`${p.kind} ${p.campaignId ?? ""}`}
            className="flex flex-col gap-2.5 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between sm:gap-5"
          >
            <span className="min-w-0 break-words">{p.message}</span>
            <span className="shrink-0 empty:hidden">{problemFix(p, canAddAddress)}</span>
          </li>
        ))}
      </ul>
    </Notice>
  );
}

/** One of the first steps. */
function Step({ title, line, action }: { title: string; line: string; action: ReactNode }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-5 py-4">
      <div className="min-w-0 flex-1 basis-60">
        <p className="text-sm font-semibold">{title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{line}</p>
      </div>
      {action}
    </li>
  );
}

/**
 * Until the first campaign goes out: the three things that get it there. The gold button is the
 * next one. An offer isn't needed to send, so whoever can't make one goes straight to writing.
 */
export function GetStartedPanel({
  peopleCount,
  hasOffer,
  canMakeOffer,
}: {
  peopleCount: number;
  hasOffer: boolean;
  canMakeOffer: boolean;
}) {
  const nextStep = !hasOffer && canMakeOffer ? 1 : peopleCount === 0 ? 2 : 3;
  const look = (step: number) => (step === nextStep ? "default" : "glass");
  return (
    <GlassPanel title="Get started" flush>
      <ol className="divide-y divide-glass-border border-t border-glass-border">
        <Step
          title="1. Create an offer"
          line={
            hasOffer || canMakeOffer
              ? "A promo code to include in the email. Not required to send."
              : "A promo code to include in the email, created by an admin. Not required to send."
          }
          action={
            hasOffer ? (
              <Badge tone="success">Complete</Badge>
            ) : canMakeOffer ? (
              <Button asChild variant={look(1)} size="pill">
                <Link href="/admin/marketing/offers/new">New offer</Link>
              </Button>
            ) : null
          }
        />
        <Step
          title="2. Review the mailing list"
          line={peopleCount > 0 ? `${plural(peopleCount, "subscriber")}.` : "No subscribers yet."}
          action={
            <Button asChild variant={look(2)} size="pill">
              <Link href={MAILING_LIST_PATH}>{peopleCount > 0 ? "View list" : "Add contacts"}</Link>
            </Button>
          }
        />
        <Step
          title="3. Create a campaign"
          line="Start from a template, edit it, then send or schedule it."
          action={
            <Button asChild variant={look(3)} size="pill">
              <Link href={newCampaignPath()}>New campaign</Link>
            </Button>
          }
        />
      </ol>
    </GlassPanel>
  );
}

/** The next campaign to go out, or the one going out now: its picture, its name, and when. */
export function NextScheduledPanel({ next, now }: { next: CampaignListItem | null; now: Date }) {
  if (next === null) {
    return (
      <GlassPanel
        title="Next scheduled"
        aside={
          <Button asChild variant="glass" size="pill-sm">
            <Link href={CALENDAR_PATH}>View calendar</Link>
          </Button>
        }
      >
        <EmptyLine>No campaign is scheduled.</EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel title="Next scheduled" flush>
      <CampaignPicture url={next.imageUrl} size="band" />
      <div className="flex flex-col gap-4 p-5">
        <div>
          <p className="line-clamp-2 text-sm font-semibold break-words">{campaignLabel(next)}</p>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">
            {scheduleSentence(next, now)}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {next.offerCode ? <Badge tone="offer">{next.offerCode}</Badge> : <span />}
          <Button asChild variant="glass" size="pill-sm">
            <Link href={`${CAMPAIGNS_PATH}/${next.id}`}>View campaign</Link>
          </Button>
        </div>
      </div>
    </GlassPanel>
  );
}

/** Every code guests can use now, and how often it was. */
export function ActiveOffersPanel({ offers, now }: { offers: OfferListItem[]; now: Date }) {
  const aside = (
    <Button asChild variant="glass" size="pill-sm">
      <Link href={OFFERS_PATH}>View all</Link>
    </Button>
  );
  if (offers.length === 0) {
    return (
      <GlassPanel title="Active offers" aside={aside}>
        <EmptyLine>No offer is active.</EmptyLine>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel title="Active offers" aside={aside} flush>
      <ul className="divide-y divide-glass-border border-t border-glass-border">
        {offers.map((o) => {
          const hurry = hurryWords(o, now);
          return (
            <li key={o.id}>
              <Link href={`${OFFERS_PATH}/${o.id}`} className={ROW}>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge tone="offer">{o.code}</Badge>
                    <span className="text-sm font-semibold">{dealFigure(o)} off</span>
                  </span>
                  <span
                    className={cn(
                      "mt-1.5 block text-xs",
                      hurry ? "font-semibold text-warning" : "text-muted-foreground"
                    )}
                  >
                    {hurry ?? daysWords(o, now)}
                  </span>
                </span>
                <span className="shrink-0 text-right text-sm font-semibold tabular-nums">
                  {usedWords(o)}{" "}
                  <span className="mt-0.5 block text-xs font-normal text-muted-foreground">
                    redeemed
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </GlassPanel>
  );
}

/** Four numbers across the top of the page, split by hairlines: two by two on a phone. */
export function NumbersPanel({ overview }: { overview: MarketingOverview }) {
  return (
    <GlassPanel flush>
      <dl className="grid grid-cols-2 md:grid-cols-4">
        {overviewFigures(overview).map(({ label, value, line }) => (
          <GlassFigure
            key={label}
            label={label}
            value={
              value === null ? (
                <span className="text-sm">Not available</span>
              ) : (
                <span className="text-2xl tracking-tight">{value}</span>
              )
            }
            line={line}
            className="border-glass-border even:border-l max-md:nth-[n+3]:border-t md:not-first:border-l"
          />
        ))}
      </dl>
    </GlassPanel>
  );
}

const HEAD = "px-3 py-2.5 text-left text-xs font-medium text-muted-foreground first:pl-5 last:pr-5";
const CELL = "sm:px-3 sm:py-3 sm:align-middle sm:first:pl-5 sm:last:pr-5";

/** The last campaigns that went out, side by side: what came of each, as shares that compare. */
export function RecentCampaignsPanel({ recent, now }: { recent: CampaignListItem[]; now: Date }) {
  if (recent.length === 0) return null;
  return (
    <GlassPanel
      title="Recent campaigns"
      flush
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href={CAMPAIGNS_PATH}>View all</Link>
        </Button>
      }
    >
      <table className="w-full border-t border-glass-border">
        <thead className="bg-glass-inset max-sm:sr-only">
          <tr>
            <th className={HEAD}>Campaign</th>
            <th className={cn(HEAD, "text-right")}>Delivered</th>
            <th className={HEAD}>Open rate</th>
            <th className={HEAD}>Click rate</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-glass-border sm:border-t sm:border-glass-border">
          {recent.map((c) => (
            <CampaignRow key={c.id} campaign={c} now={now} />
          ))}
        </tbody>
      </table>
    </GlassPanel>
  );
}

function CampaignRow({ campaign: c, now }: { campaign: CampaignListItem; now: Date }) {
  const r = c.results;
  const counted = r !== null && clicksCounted(r);
  return (
    // The name's link covers the row.
    <tr className="relative transition-colors hover:bg-glass-inset has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring has-[a:focus-visible]:ring-inset max-sm:block max-sm:px-5 max-sm:py-3.5">
      <td className={cn(CELL, "max-sm:block")}>
        <span className="flex items-center gap-3">
          <CampaignPicture url={c.imageUrl} />
          <span className="min-w-0">
            <Link
              href={`${CAMPAIGNS_PATH}/${c.id}`}
              className="line-clamp-2 text-sm font-semibold wrap-anywhere outline-none after:absolute after:inset-0"
            >
              {campaignLabel(c)}
            </Link>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {`Sent ${whenWords(c, now)}`}
              {c.recipientCount === null ? "" : ` to ${plural(c.recipientCount, "recipient")}`}
            </span>
            <span className="mt-1 block text-xs font-semibold sm:hidden">{resultsWords(r)}</span>
          </span>
        </span>
      </td>
      {r === null ? (
        <td colSpan={3} className={cn(CELL, "text-sm text-muted-foreground max-sm:hidden")}>
          No results yet
        </td>
      ) : (
        <>
          <td className={cn(CELL, "text-right text-sm font-semibold tabular-nums max-sm:hidden")}>
            {r.delivered.toLocaleString("en-US")}
          </td>
          <td className={cn(CELL, "max-sm:hidden")}>
            <Rate n={counted ? r.opened : null} of={r.delivered} />
          </td>
          <td className={cn(CELL, "max-sm:hidden")}>
            <Rate n={counted ? r.clicked : null} of={r.delivered} />
          </td>
        </>
      )}
    </tr>
  );
}

/** Emails someone started and hasn't sent: the ones planned for a day first. */
export function DraftsPanel({ drafts, now }: { drafts: CampaignListItem[]; now: Date }) {
  if (drafts.length === 0) return null;
  return (
    <GlassPanel title="Drafts" flush>
      <ul className="divide-y divide-glass-border border-t border-glass-border">
        {drafts.map((c) => (
          <li key={c.id}>
            <Link href={`${CAMPAIGNS_PATH}/${c.id}`} className={ROW}>
              <span className="flex min-w-0 items-center gap-3">
                <CampaignPicture url={c.imageUrl} />
                <span className="min-w-0">
                  <span className="line-clamp-2 text-sm font-semibold wrap-anywhere">
                    {campaignLabel(c)}
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {whenWords(c, now)}
                  </span>
                </span>
              </span>
              {c.offerCode ? <Badge tone="offer">{c.offerCode}</Badge> : null}
            </Link>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
