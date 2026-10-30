"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { createColumnHelper } from "@tanstack/react-table";
import { BoatThumb } from "@/features/availability/components/FreeBoats";
import type { BoatListItem, PaginatedBoatsResponse } from "@/features/boats/boat.types";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { regionName } from "@/features/boats/boat-presentation";
import { cn } from "@/shared/lib/utils/general-utils";
import { formatCents } from "@/shared/money";
import { BoatChip, BoatStatusChip } from "./BoatChips";

const columnHelper = createColumnHelper<BoatListItem>();

/**
 * A column a phone leaves out (it shows the boat and its status), at a set
 * width from md, so the columns stay put from page to page and the boat's
 * name takes what's left.
 */
const wide = (width: string, align = "") => ({
  headerClassName: cn("hidden md:table-cell", width, align),
  cellClassName: cn("hidden md:table-cell", align),
});

/**
 * The fleet. A row opens that boat's page, where it's edited or deleted.
 * Owner shows only when it says something about the boats the filters find
 * (`columns`, worked out over every page, so the columns stay put as you
 * page): for the KOS fleet alone it would say the same on every row. One
 * cell says whose boat it is and, for an owner's, whether KOS asks them
 * first ("Harbor Line · asks first", "· pre-approved"). Each boat's page has
 * both, and the Owner filter finds an owner's boats.
 */
export function AdminBoatsTable({
  boats,
  columns: shown,
}: {
  boats: BoatListItem[];
  columns: PaginatedBoatsResponse["columns"];
}) {
  const router = useRouter();
  const visibility = { owner: shown.owner || shown.approval };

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
        id: "owner",
        header: "Owner",
        meta: wide("md:w-60"),
        // The fleet's boats quiet, so an owner's boat stands out among them; a KOS fleet boat is
        // never asked, so only an owner's says whether KOS asks first.
        cell: ({ row }) => {
          const boat = row.original;
          if (boat.ownerIsHouse) {
            return (
              <span className="line-clamp-1 text-sm text-muted-foreground">{boat.ownerName}</span>
            );
          }
          return (
            <span className="line-clamp-1 text-sm text-foreground/85">
              {boat.ownerName || "No owner"}
              <span className="text-muted-foreground">
                {" "}
                · {boat.ownerApproval === "PRE_APPROVED" ? "pre-approved" : "asks first"}
              </span>
            </span>
          );
        },
      }),
      columnHelper.accessor("regionId", {
        header: "Region",
        meta: wide("md:w-36"),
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
          headerClassName: "hidden text-right sm:table-cell sm:w-36",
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
        meta: { headerClassName: "md:w-48" },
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
      columnVisibility={visibility}
      onRowClick={(boat) => router.push(`/admin/boats/${boat.id}`)}
      emptyTitle="No boats found"
      emptyDescription="Try a different search or view, or add a new boat."
    />
  );
}
