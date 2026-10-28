"use client";

import { useMemo, useState } from "react";
import { createColumnHelper } from "@tanstack/react-table";
import { PackagePlus } from "lucide-react";

import { formatCentsAsCurrency } from "@/shared/lib/utils/money-utils";
import { cn } from "@/shared/lib/utils/general-utils";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { addOnCategoryLabel } from "@/features/add-ons/add-on.constants";
import { AddOnFormModal } from "@/features/add-ons/components/AddOnFormModal";
import type { AddOnListItem } from "@/features/add-ons/add-on.types";

const columnHelper = createColumnHelper<AddOnListItem>();

/** The add-on catalog. A row opens it to edit (or delete). */
export function AdminAddOnsTable({ addOns }: { addOns: AddOnListItem[] }) {
  const [editing, setEditing] = useState<AddOnListItem | null>(null);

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
        meta: { headerClassName: "hidden sm:table-cell", cellClassName: "hidden sm:table-cell" },
        cell: (info) => (
          <span className="text-sm text-muted-foreground">
            {addOnCategoryLabel(info.getValue())}
          </span>
        ),
      }),
      columnHelper.accessor("defaultPriceCents", {
        header: "Suggested price",
        meta: { headerClassName: "text-right", cellClassName: "text-right" },
        cell: (info) => {
          const cents = info.getValue();
          return (
            <span className="text-sm font-medium tabular-nums">
              {cents != null ? formatCentsAsCurrency(cents) : "—"}
            </span>
          );
        },
      }),
      columnHelper.accessor("defaultCostCents", {
        header: "Cost to KOS",
        meta: {
          headerClassName: "hidden text-right md:table-cell",
          cellClassName: "hidden text-right md:table-cell",
        },
        cell: ({ row }) => {
          const cents = row.original.defaultCostCents;
          return (
            <div className="min-w-0">
              <div className="text-sm tabular-nums text-foreground">
                {cents != null ? formatCentsAsCurrency(cents) : "—"}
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
        cell: (info) => (
          <span
            className={cn(
              "inline-flex h-6 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold ring-1 ring-inset ring-glass-border",
              info.getValue()
                ? "bg-glass-strong text-foreground/85"
                : "bg-glass-inset text-muted-foreground"
            )}
          >
            {info.getValue() ? "Active" : "Off"}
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
        onRowClick={setEditing}
        emptyIcon={PackagePlus}
        emptyTitle="No add-ons to show"
        emptyDescription="Add one with the + button, or try a different search or view."
      />
      <AddOnFormModal
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        addOn={editing}
      />
    </>
  );
}
