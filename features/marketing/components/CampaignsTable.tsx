"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { SegmentedPills } from "@/shared/admin/filters";
import { Badge } from "@/shared/components/ui/badge";
import { cn } from "@/shared/lib/utils/general-utils";
import { CAMPAIGN_VIEWS, campaignsIn, type CampaignView } from "./campaign-list";
import { CampaignPicture } from "./campaign-picture";
import { CampaignStatusBadge } from "./campaign-status";
import { NoNumber, ResultRate } from "./rate";
import { campaignDate } from "./screen-words";
import { CAMPAIGNS_PATH, resultsWords, whenWords } from "./suite/suite-words";

const VIEWS: Record<CampaignView, { label: string; empty: string; fills: string }> = {
  drafts: {
    label: "Drafts",
    empty: "No drafts",
    fills: "A campaign stays here until it is sent or scheduled.",
  },
  scheduled: {
    label: "Scheduled",
    empty: "No scheduled campaigns",
    fills: "Review a draft to schedule it.",
  },
  sent: {
    label: "Sent",
    empty: "No sent campaigns",
    fills: "Results appear here after a campaign is sent.",
  },
};

const columnHelper = createColumnHelper<CampaignListItem>();

/** Columns a phone leaves out: there, a campaign's status, date and results are under its name. */
const FROM_MD = "hidden md:table-cell";
/** A number's column, right-aligned, only where there's room for all seven. */
const NUMBER = "hidden text-right xl:table-cell";

const columnClass = (className: string) => ({
  headerClassName: className,
  cellClassName: className,
});

/** What a status has no numbers for yet: its columns keep their place, with nothing in them. */
const EMPTY_COLUMNS: Record<CampaignView, readonly string[]> = {
  drafts: ["recipients", "delivered", "opened", "clicked"],
  scheduled: ["delivered", "opened", "clicked"],
  sent: [],
};

function Count({ n }: { n: number | null }) {
  if (n === null) return <NoNumber />;
  return <span className="text-sm font-semibold tabular-nums">{n.toLocaleString("en-US")}</span>;
}

/** All but Campaign have a width, and Campaign takes the rest: no column moves from one status to another. */
function columnsFor(now: Date) {
  return [
    columnHelper.accessor("name", {
      header: "Campaign",
      cell: ({ row: { original: c } }) => (
        <div className="flex items-center gap-3">
          <CampaignPicture url={c.imageUrl} />
          <div className="min-w-0">
            <div className="flex max-w-[24rem] flex-wrap items-center gap-x-2.5 gap-y-1">
              <Link
                href={`${CAMPAIGNS_PATH}/${c.id}`}
                // The row's own press would open it a second time.
                onClick={(e) => e.stopPropagation()}
                className="line-clamp-2 max-w-full rounded-sm text-sm font-semibold wrap-anywhere whitespace-normal outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {campaignLabel(c)}
              </Link>
              {c.offerCode ? <Badge tone="offer">{c.offerCode}</Badge> : null}
            </div>
            <PhoneLines campaign={c} now={now} />
          </div>
        </div>
      ),
    }),
    columnHelper.accessor("status", {
      header: "Status",
      meta: columnClass(`${FROM_MD} w-24`),
      cell: ({ row: { original: c } }) => (
        <CampaignStatusBadge status={c.status} failed={c.failedSend !== null} />
      ),
    }),
    columnHelper.display({
      id: "date",
      header: "Date",
      meta: columnClass(`${FROM_MD} w-34`),
      cell: ({ row }) => {
        const { day, note } = campaignDate(row.original, now);
        return (
          <div className="whitespace-nowrap">
            <span className={cn("block text-sm", note === null && "text-muted-foreground")}>
              {day}
            </span>
            {note ? <span className="block text-xs text-muted-foreground">{note}</span> : null}
          </div>
        );
      },
    }),
    columnHelper.accessor("recipientCount", {
      id: "recipients",
      header: "Recipients",
      meta: columnClass(`${NUMBER} w-20`),
      cell: (info) => <Count n={info.getValue()} />,
    }),
    columnHelper.display({
      id: "delivered",
      header: "Delivered",
      meta: columnClass(`${NUMBER} w-20`),
      cell: ({ row }) => <Count n={row.original.results?.delivered ?? null} />,
    }),
    columnHelper.display({
      id: "opened",
      header: "Open rate",
      // Clear of the right-aligned numbers before it.
      meta: columnClass(`${FROM_MD} w-30 xl:w-34 xl:pl-6`),
      cell: ({ row }) => <ResultRate results={row.original.results} of="opened" />,
    }),
    columnHelper.display({
      id: "clicked",
      header: "Click rate",
      meta: columnClass(`${FROM_MD} w-32`),
      cell: ({ row }) => <ResultRate results={row.original.results} of="clicked" />,
    }),
  ];
}

/**
 * The campaigns under All, Drafts, Scheduled and Sent (?show=): each one's picture, name and
 * code, its status and date, how many it went to, and what came of it. The name is the link, for
 * the keyboard; a press anywhere on the row opens it too.
 */
export function CampaignsTable({ campaigns, now }: { campaigns: CampaignListItem[]; now: Date }) {
  const router = useRouter();
  const [show, setShow] = useQueryState("show", parseAsStringLiteral(CAMPAIGN_VIEWS));
  const shown = useMemo(() => campaignsIn(campaigns, show), [campaigns, show]);
  const columns = useMemo(() => {
    const empty = show ? EMPTY_COLUMNS[show] : [];
    return columnsFor(now).map((column) =>
      column.id && empty.includes(column.id) ? { ...column, header: "", cell: () => null } : column
    );
  }, [now, show]);
  return (
    // A phone's one column needs no header: it stays for screen readers.
    <div className="flex min-w-0 flex-col gap-5 max-md:[&_thead]:sr-only">
      <SegmentedPills
        label="Status"
        fill
        options={[
          { value: null, label: "All", count: campaigns.length },
          ...CAMPAIGN_VIEWS.map((view) => ({
            value: view,
            label: VIEWS[view].label,
            count: campaignsIn(campaigns, view).length,
          })),
        ]}
        value={show}
        onChange={(view) => void setShow(view)}
      />
      <AdminDataTable
        data={shown}
        columns={columns}
        onRowClick={(c) => router.push(`${CAMPAIGNS_PATH}/${c.id}`)}
        emptyTitle={show ? VIEWS[show].empty : "No campaigns yet"}
        emptyDescription={
          show ? VIEWS[show].fills : "Create an email campaign for your subscribers."
        }
      />
    </div>
  );
}

/** What a phone has no columns for. */
function PhoneLines({ campaign: c, now }: { campaign: CampaignListItem; now: Date }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs whitespace-normal text-muted-foreground md:hidden">
      <CampaignStatusBadge status={c.status} failed={c.failedSend !== null} />
      <span>{whenWords(c, now)}</span>
      {c.status === "SENT" ? (
        <span className="basis-full font-semibold text-foreground">{resultsWords(c.results)}</span>
      ) : null}
    </div>
  );
}
