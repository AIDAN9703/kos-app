"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import type { CampaignListItem } from "@/features/marketing/marketing.types";
import { listLabel } from "@/features/marketing/domain/lists";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { CampaignStatusBadge, campaignDay, effectiveStatus } from "./campaign-status";

const columnHelper = createColumnHelper<CampaignListItem>();

/** Columns a phone leaves out, so the name, status and date fit. */
const PHONE_HIDDEN = {
  headerClassName: "hidden md:table-cell",
  cellClassName: "hidden md:table-cell",
};

/**
 * Every campaign, newest first. A row opens it. Subject and Recipients show
 * once a campaign has one (drafts have neither), not as a column of dashes.
 */
export function CampaignsTable({ campaigns }: { campaigns: CampaignListItem[] }) {
  const router = useRouter();
  const columnVisibility = useMemo(
    () => ({
      subject: campaigns.some((c) => c.subject),
      recipientCount: campaigns.some((c) => c.recipientCount != null),
    }),
    [campaigns]
  );
  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Campaign",
        cell: (info) => (
          <span className="block max-w-[18rem] truncate text-sm font-medium text-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      columnHelper.accessor("subject", {
        header: "Subject",
        meta: PHONE_HIDDEN,
        cell: (info) => (
          <span className="block max-w-[22rem] truncate text-sm text-muted-foreground">
            {info.getValue() || "—"}
          </span>
        ),
      }),
      columnHelper.accessor("audience", {
        header: "Audience",
        meta: PHONE_HIDDEN,
        cell: (info) => (
          <span className="whitespace-nowrap text-sm text-muted-foreground">
            {listLabel(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("status", {
        header: "Status",
        cell: ({ row }) => <CampaignStatusBadge campaign={row.original} />,
      }),
      columnHelper.display({
        id: "date",
        header: "Date",
        // The last column on a phone (Recipients is hidden), so it takes the table's end padding there.
        meta: { headerClassName: "pr-5 md:pr-2", cellClassName: "pr-5 md:pr-2" },
        cell: ({ row }) => {
          const c = row.original;
          const date =
            effectiveStatus(c) === "SENT"
              ? (c.sentAt ?? c.scheduledAt)
              : c.status === "SCHEDULED"
                ? c.scheduledAt
                : c.updatedAt;
          return (
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              {date ? campaignDay(date) : "—"}
            </span>
          );
        },
      }),
      columnHelper.accessor("recipientCount", {
        header: "Recipients",
        meta: PHONE_HIDDEN,
        cell: (info) => (
          <span className="text-sm tabular-nums text-muted-foreground">
            {info.getValue()?.toLocaleString() ?? "—"}
          </span>
        ),
      }),
    ],
    []
  );
  return (
    <AdminDataTable
      data={campaigns}
      columns={columns}
      columnVisibility={columnVisibility}
      onRowClick={(c) => router.push(`/admin/marketing/campaigns/${c.id}`)}
      emptyTitle="No campaigns yet"
      emptyDescription="Start one with New campaign. It saves as a draft until you send it."
    />
  );
}
