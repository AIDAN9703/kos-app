"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { Anchor } from "lucide-react";
import { ApprovalChip, BoatThumb } from "@/features/availability/components/FreeBoats";
import { ownerApproval } from "@/features/availability/domain/free-boats";
import type { BoatListItem } from "@/features/boats/boat.types";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { regionName } from "@/features/boats/boat-presentation";
import { formatCents } from "@/shared/money";
import { BoatChip, BoatStatusChip } from "./BoatChips";

const columnHelper = createColumnHelper<BoatListItem>();

/** Columns a phone leaves out: it shows the boat and its status. */
const WIDE = { headerClassName: "hidden md:table-cell", cellClassName: "hidden md:table-cell" };

/** The fleet. A row opens that boat's page, where it's edited or deleted. */
export function AdminBoatsTable({ boats }: { boats: BoatListItem[] }) {
  const router = useRouter();

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        id: "boat",
        header: "Boat",
        cell: ({ row }) => {
          const boat = row.original;
          return (
            <div className="flex min-w-0 items-center gap-3">
              <BoatThumb
                image={boat.mainImage}
                sizes="40px"
                className="size-10 rounded-xl ring-1 ring-glass-border"
              />
              <div className="min-w-0">
                <div className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                  {boat.name}
                </div>
                <div className="truncate text-xs text-muted-foreground">
                  {[
                    boat.lengthFt ? `${boat.lengthFt} ft` : null,
                    boat.capacity ? `${boat.capacity} guests` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "—"}
                </div>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor("ownerName", {
        header: "Owner",
        meta: WIDE,
        cell: (info) => (
          <span className="text-sm text-foreground/85">{info.getValue() || "—"}</span>
        ),
      }),
      columnHelper.accessor("ownerApproval", {
        header: "Owner approval",
        meta: WIDE,
        // A KOS fleet boat is never asked; the Owner column already says whose it is.
        cell: ({ row }) =>
          row.original.ownerIsHouse ? (
            <span className="text-sm text-muted-foreground">—</span>
          ) : (
            <ApprovalChip approval={ownerApproval(row.original)} />
          ),
      }),
      columnHelper.accessor("regionId", {
        header: "Region",
        meta: WIDE,
        cell: (info) => {
          const region = regionName(info.getValue());
          return region ? (
            <span className="text-sm text-foreground/85">{region}</span>
          ) : (
            <span className="text-sm text-warning">Not set</span>
          );
        },
      }),
      columnHelper.accessor("fromCents", {
        header: "Cheapest rate",
        meta: {
          headerClassName: "hidden text-right sm:table-cell",
          cellClassName: "hidden text-right sm:table-cell",
        },
        cell: (info) => {
          const cents = info.getValue();
          return cents != null ? (
            <span className="text-sm font-semibold tabular-nums text-foreground">
              {formatCents(cents, { showZeroCents: false })}
            </span>
          ) : (
            <BoatChip tone="warning">No rate</BoatChip>
          );
        },
      }),
      columnHelper.accessor("active", {
        header: "Status",
        cell: ({ row }) => (
          <div className="flex flex-wrap gap-1">
            <BoatStatusChip
              active={row.original.active}
              awaitingSetup={row.original.awaitingSetup}
            />
            {row.original.featured ? <BoatChip tone="neutral">Featured</BoatChip> : null}
          </div>
        ),
      }),
    ],
    []
  );

  return (
    <AdminDataTable
      data={boats}
      columns={columns}
      onRowClick={(boat) => router.push(`/admin/boats/${boat.id}`)}
      emptyIcon={Anchor}
      emptyTitle="No boats found"
      emptyDescription="Try a different search or view, or add a new boat."
    />
  );
}
