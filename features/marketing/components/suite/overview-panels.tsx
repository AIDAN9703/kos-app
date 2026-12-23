import type { ReactNode } from "react";
import Link from "next/link";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import type {
  CampaignListItem,
  MarketingOverview,
  MarketingProblem,
} from "@/features/marketing/marketing.types";
import { EmptyLine } from "@/shared/admin/components/EmptyState";
import { GlassFigure, GlassPanel } from "@/shared/admin/components/glass";
import { Notice } from "@/shared/components/blocks/notice";
import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { AddAddressButton } from "../AddAddressButton";
import { scheduleSentence } from "../campaign-outcome";
import { CampaignStatusBadge } from "../campaign-status";
import { people } from "../screen-words";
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

/** The button that fixes it, when this viewer can: the message says who else does. */
function problemFix(p: MarketingProblem, canAddAddress: boolean): ReactNode {
  if (p.kind === "address") return canAddAddress ? <AddAddressButton /> : null;
  if (p.kind === "sync") return <SyncContactsButton variant="ink" pending={p.waiting ?? 0} />;
  return (
    <Button asChild variant="ink" size="pill-sm">
      <Link href={`${CAMPAIGNS_PATH}/${p.campaignId}`}>See the campaign</Link>
    </Button>
  );
}

/** What's wrong, all of it in the page's one orange block, each with its fix. */
export function OverviewProblems({
  problems,
  canAddAddress,
}: {
  problems: MarketingProblem[];
  canAddAddress: boolean;
}) {
  if (problems.length === 0) return null;
  return (
    <Notice
      tone="warning"
      title={problems.length === 1 ? "Look at this first" : "Look at these first"}
    >
      <ul className="divide-y divide-border">
        {problems.map((p) => (
          <li
            // Not its words: they count what's left, and a new key would restart Sync now halfway.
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
        <p className="text-lead font-semibold">{title}</p>
        <p className="text-meta">{line}</p>
      </div>
      {action}
    </li>
  );
}

/**
 * Until the first campaign goes out: the three things that get it there. The gold button is the
 * next one. An offer isn't needed to send, so whoever can't make one goes straight to writing.
 */
export function FirstCampaignPanel({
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
    <GlassPanel title="Get your first campaign out" flush>
      <ol className="divide-y divide-glass-border border-t border-glass-border">
        <Step
          title="1. Make an offer"
          line={
            hasOffer || canMakeOffer
              ? "A code guests type for money off. You can send without one too."
              : "A code guests type for money off. An admin makes them. You can send without one."
          }
          action={
            hasOffer ? (
              <Badge tone="success">Done</Badge>
            ) : canMakeOffer ? (
              <Button asChild variant={look(1)} size="pill">
                <Link href="/admin/marketing/offers/new">New offer</Link>
              </Button>
            ) : null
          }
        />
        <Step
          title="2. See who gets our emails"
          line={
            peopleCount > 0
              ? `${people(peopleCount)} on the mailing list.`
              : "Nobody is on the mailing list yet. Add people first."
          }
          action={
            <Button asChild variant={look(2)} size="pill">
              <Link href={MAILING_LIST_PATH}>{peopleCount > 0 ? "See them" : "Add people"}</Link>
            </Button>
          }
        />
        <Step
          title="3. Write and send"
          line="Pick a starter, change the words, and choose when it goes."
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

/** The next campaign to go out, or the one going out now. */
export function NextOutPanel({ next, now }: { next: CampaignListItem | null; now: Date }) {
  if (next === null) {
    return (
      <GlassPanel title="Next out">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
          <EmptyLine>Nothing is scheduled.</EmptyLine>
          <Button asChild variant="glass" size="pill">
            <Link href={CALENDAR_PATH}>Plan the next one</Link>
          </Button>
        </div>
      </GlassPanel>
    );
  }
  return (
    <GlassPanel title="Next out" aside={<CampaignStatusBadge status={next.status} />}>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div className="min-w-0 flex-1 basis-60">
          <p className="line-clamp-2 text-heading font-semibold break-words">
            {campaignLabel(next)}
          </p>
          <p className="mt-1 text-body">{scheduleSentence(next, now)}</p>
        </div>
        <Button asChild variant="glass" size="pill">
          <Link href={`${CAMPAIGNS_PATH}/${next.id}`}>Open it</Link>
        </Button>
      </div>
    </GlassPanel>
  );
}

/** Four numbers, split by hairlines: two by two on a phone. */
export function NumbersPanel({ overview }: { overview: MarketingOverview }) {
  return (
    <GlassPanel flush>
      <dl className="grid grid-cols-2 md:grid-cols-4">
        {overviewFigures(overview).map(({ label, value, line }) => (
          <GlassFigure
            key={label}
            label={<span className="text-meta text-foreground">{label}</span>}
            value={
              value === null ? (
                <span className="text-lead">Not counted yet</span>
              ) : (
                <span className="text-heading sm:text-display">{value}</span>
              )
            }
            line={<span className="text-meta">{line}</span>}
            className="border-glass-border even:border-l max-md:nth-[n+3]:border-t md:not-first:border-l"
          />
        ))}
      </dl>
    </GlassPanel>
  );
}

/** The last campaigns that went out, with what came of each. */
export function LastCampaignsPanel({ recent, now }: { recent: CampaignListItem[]; now: Date }) {
  if (recent.length === 0) return null;
  return (
    <GlassPanel
      title="Last campaigns"
      flush
      aside={
        <Button asChild variant="glass" size="pill-sm">
          <Link href={CAMPAIGNS_PATH}>See all</Link>
        </Button>
      }
    >
      <ul className="divide-y divide-glass-border border-t border-glass-border">
        {recent.map((c) => (
          <li key={c.id}>
            <Link
              href={`${CAMPAIGNS_PATH}/${c.id}`}
              className="flex flex-col gap-x-5 gap-y-1 px-5 py-3.5 transition-colors outline-none hover:bg-glass-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:flex-row sm:items-center sm:justify-between"
            >
              <span className="min-w-0">
                <span className="block truncate text-body font-semibold">{campaignLabel(c)}</span>
                <span className="block text-meta">
                  {`Sent ${whenWords(c, now)}`}
                  {c.recipientCount === null ? "" : ` to ${people(c.recipientCount)}`}
                </span>
              </span>
              <span className="shrink-0 text-meta font-semibold">
                {c.results ? resultsWords(c.results) : "No results yet"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </GlassPanel>
  );
}
