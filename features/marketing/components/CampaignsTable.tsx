"use client";

import { useMemo } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { Mail } from "lucide-react";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { campaignLabel } from "@/features/marketing/domain/campaign-words";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { Badge } from "@/shared/components/ui/badge";
import { CampaignStatusBadge } from "./campaign-status";
import { CAMPAIGNS_PATH, resultsWords, whenWords, whoGetsIt } from "./suite/suite-words";

const columnHelper = createColumnHelper<CampaignListItem>();

/** Columns a phone leaves out: there, a campaign's day and results are under its name. */
const PHONE_HIDDEN = {
  headerClassName: "hidden md:table-cell",
  cellClassName: "hidden md:table-cell",
};

/** The email's picture, or an envelope for one without. */
function Picture({ url }: { url: string | null }) {
  return (
    <span className="grid h-10 w-15 shrink-0 place-items-center overflow-hidden rounded-lg bg-glass-inset max-sm:hidden">
      {url ? (
        <Image
          src={url}
          alt=""
          width={60}
          height={40}
          // Next.js resizes pictures from our own image host only: any other shows as it is.
          unoptimized={!url.startsWith("https://ik.imagekit.io/")}
          className="size-full object-cover"
        />
      ) : (
        <Mail aria-hidden className="size-4 text-muted-foreground" />
      )}
    </span>
  );
}

/**
 * Every campaign, the last changed first: its picture, name and code, who gets it, when, and
 * what came of it, once any has results. The name is the link, for the keyboard; a press
 * anywhere on the row opens it too.
 */
export function CampaignsTable({ campaigns, now }: { campaigns: CampaignListItem[]; now: Date }) {
  const router = useRouter();
  const columnVisibility = useMemo(
    () => ({ results: campaigns.some((c) => c.results) }),
    [campaigns]
  );
  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Campaign",
        cell: ({ row: { original: c } }) => (
          <div className="flex items-center gap-3">
            <Picture url={c.imageUrl} />
            <div className="flex max-w-[11.5rem] min-w-0 flex-col items-start gap-1 sm:max-w-[18rem] xl:max-w-[26rem]">
              <Link
                href={`${CAMPAIGNS_PATH}/${c.id}`}
                // The row's own press would open it a second time.
                onClick={(e) => e.stopPropagation()}
                className="line-clamp-2 max-w-full rounded-sm text-body font-semibold wrap-anywhere whitespace-normal outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {campaignLabel(c)}
              </Link>
              <span className="text-meta md:hidden">{whenWords(c, now)}</span>
              {c.results ? (
                <span className="text-meta font-semibold whitespace-normal md:hidden">
                  {resultsWords(c.results)}
                </span>
              ) : null}
              {c.offerCode ? <Badge tone="offer">{c.offerCode}</Badge> : null}
            </div>
          </div>
        ),
      }),
      columnHelper.accessor("status", {
        header: "Status",
        // The last column on a phone, so it takes the table's end padding there.
        meta: { headerClassName: "pr-5 md:pr-2", cellClassName: "pr-5 md:pr-2" },
        cell: (info) => <CampaignStatusBadge status={info.getValue()} />,
      }),
      columnHelper.display({
        id: "who",
        header: "Who gets it",
        meta: PHONE_HIDDEN,
        cell: ({ row }) => (
          <span className="block max-w-[16rem] truncate text-meta">{whoGetsIt(row.original)}</span>
        ),
      }),
      columnHelper.display({
        id: "when",
        header: "When",
        meta: PHONE_HIDDEN,
        cell: ({ row }) => (
          <span className="text-meta whitespace-nowrap">{whenWords(row.original, now)}</span>
        ),
      }),
      columnHelper.accessor("results", {
        header: "Results",
        meta: PHONE_HIDDEN,
        cell: ({ row: { original: c } }) => (
          <span className="text-meta font-semibold whitespace-nowrap">
            {c.results ? resultsWords(c.results) : c.status === "SENT" ? "No results yet" : null}
          </span>
        ),
      }),
    ],
    [now]
  );
  return (
    <AdminDataTable
      data={campaigns}
      columns={columns}
      columnVisibility={columnVisibility}
      onRowClick={(c) => router.push(`${CAMPAIGNS_PATH}/${c.id}`)}
      emptyTitle="No campaigns yet"
      emptyDescription="Write an email once, and everyone on your mailing list gets it."
    />
  );
}
