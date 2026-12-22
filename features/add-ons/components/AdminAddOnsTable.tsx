"use client";

import { useMemo, useState } from "react";
import { createColumnHelper } from "@tanstack/react-table";

import { formatCents } from "@/shared/money";
import { cn } from "@/shared/lib/utils/general-utils";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { addOnCategoryLabel } from "@/features/add-ons/add-on.constants";
import { AddOnFormModal } from "@/features/add-ons/components/AddOnFormModal";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";

const columnHelper = createColumnHelper<AddOnListItem>();

const money = (cents: number) => formatCents(cents, { showZeroCents: false });

/** A muted dash where an add-on has no amount, among rows that do. */
const none = <span className="text-muted-foreground">—</span>;

/**
 * The add-on catalog. A row opens it to edit (or delete, for canDelete). The price and
 * cost columns show only when a row shown has one, and Status only when one
 * is inactive: a column of dashes, or of "Active" on every row, says
 * nothing. A viewer without the economics gets no costs (the door blanks
 * them), so no cost column; `costs` says whether the dialog asks for them,
 * `prices` whether it lets the guest price change, and `canDelete` whether
 * it offers Delete.
 */
export function AdminAddOnsTable({
  addOns,
  costs = true,
  prices = true,
  canDelete = false,
}: {
  addOns: AddOnListItem[];
  /** The dialog shows the cost and vendor (listAddOns' canEditCosts). */
  costs?: boolean;
  /** The dialog changes the guest price (listAddOns' canEditPrices). */
  prices?: boolean;
  /** The dialog offers Delete (listAddOns' canDelete: boat:delete). */
  canDelete?: boolean;
}) {
  const [editing, setEditing] = useState<AddOnListItem | null>(null);

  const visibility = {
    defaultPriceCents: addOns.some((a) => a.defaultPriceCents != null),
    defaultCostCents: addOns.some((a) => a.defaultCostCents != null || a.vendor),
    isActive: addOns.some((a) => !a.isActive),
  };

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Add-on",
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-foreground">{row.original.name}</div>
            {row.original.description && (
              <div className="truncate text-xs text-muted-foreground">
                {row.original.description}
              </div>
            )}
          </div>
        ),
      }),
      columnHelper.accessor("category", {
        header: "Category",
        meta: {
          headerClassName: "hidden sm:table-cell sm:w-44",
          cellClassName: "hidden sm:table-cell",
        },
        cell: (info) => (
          <span className="text-sm text-muted-foreground">
            {addOnCategoryLabel(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("defaultPriceCents", {
        header: "Suggested price",
        meta: { headerClassName: "text-right sm:w-36", cellClassName: "text-right" },
        cell: (info) => {
          const cents = info.getValue();
          return (
            <span className="text-sm font-medium tabular-nums">
              {cents != null ? money(cents) : none}
            </span>
          );
        },
      }),
      columnHelper.accessor("defaultCostCents", {
        header: "Cost to KOS",
        meta: {
          headerClassName: "hidden text-right md:table-cell md:w-44",
          cellClassName: "hidden text-right md:table-cell",
        },
        cell: ({ row }) => {
          const cents = row.original.defaultCostCents;
          return (
            <div className="min-w-0">
              <div className="text-sm tabular-nums text-foreground">
                {cents != null ? money(cents) : none}
              </div>
              {row.original.vendor ? (
                <div className="truncate text-xs text-muted-foreground">{row.original.vendor}</div>
              ) : null}
            </div>
          );
        },
      }),
      columnHelper.accessor("isActive", {
        header: "Status",
        meta: { headerClassName: "sm:w-32" },
        cell: (info) => (
          <span
            className={cn(
              "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset ring-glass-border",
              info.getValue()
                ? "bg-glass-strong text-foreground/85"
                : "bg-glass-inset text-muted-foreground"
            )}
          >
            {info.getValue() ? "Active" : "Inactive"}
          </span>
        ),
      }),
    ],
    []
  );

  return (
    <>
      <AdminDataTable
        data={addOns}
        columns={columns}
        columnVisibility={visibility}
        onRowClick={setEditing}
        emptyTitle="No add-ons to show"
        emptyDescription="Add one with New add-on, or try a different search or view."
      />
      <AddOnFormModal
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        addOn={editing}
        costs={costs}
        prices={prices}
        canDelete={canDelete}
      />
    </>
  );
}
