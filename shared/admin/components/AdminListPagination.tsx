"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/shared/components/ui/select";
import { ADMIN_LIST_PAGE_SIZES } from "@/shared/admin/list-pagination";

interface AdminListPaginationProps {
  totalCount: number;
  totalPages: number;
  page: number;
  limit: number;
  /** What the count counts, plural: "boats". */
  entityLabel?: string;
  /** The same for one, when it isn't the plural less its "s": "person". */
  entityLabelOne?: string;
  pageSizes?: readonly number[];
  onPageChange: (page: number) => void;
  onLimitChange: (limit: number) => void;
}

/**
 * Detached, frosted pagination bar for <AdminListShell>.
 * URL updates are handled by the parent via onPageChange / onLimitChange.
 */
export function AdminListPagination({
  totalCount,
  totalPages,
  page,
  limit,
  entityLabel = "items",
  entityLabelOne,
  pageSizes = ADMIN_LIST_PAGE_SIZES,
  onPageChange,
  onLimitChange,
}: AdminListPaginationProps) {
  const rangeStart = totalCount === 0 ? 0 : (page - 1) * limit + 1;
  const rangeEnd = Math.min(page * limit, totalCount);
  const showNav = totalPages > 1;
  const counted =
    totalCount === 1 ? (entityLabelOne ?? entityLabel.replace(/s$/, "")) : entityLabel;

  const goTo = (newPage: number) => onPageChange(Math.min(Math.max(1, newPage), totalPages));

  return (
    <div className="shrink-0 pt-3">
      <div className="glass-panel flex items-center justify-between gap-4 rounded-2xl py-2 pl-5 pr-2.5">
        {/* One line at any width: on a phone the page number goes and the count stays whole. */}
        <p className="whitespace-nowrap text-sm text-muted-foreground">
          {totalCount === 0 ? (
            `No ${entityLabel}`
          ) : (
            <>
              <span className="font-semibold text-foreground">
                {rangeStart.toLocaleString()}–{rangeEnd.toLocaleString()}
              </span>{" "}
              of{" "}
              <span className="font-semibold text-foreground">{totalCount.toLocaleString()}</span>{" "}
              <span className="hidden sm:inline">{counted}</span>
            </>
          )}
        </p>

        <div className="flex shrink-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="hidden text-xs text-muted-foreground sm:inline">Per page</span>
            <Select value={String(limit)} onValueChange={(v) => onLimitChange(Number(v))}>
              {/* A pill like the toolbar's search and filters, not a form field. */}
              <SelectTrigger
                className="h-9 w-[72px] rounded-full border-glass-border bg-glass-inset px-3"
                aria-label="Rows per page"
              >
                {/* The label as children: Radix fills SelectValue only after hydration. */}
                <SelectValue>{limit}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {pageSizes.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {showNav ? (
            <div className="flex items-center gap-1.5">
              <Button
                variant="glass"
                size="icon-round"
                disabled={page <= 1}
                onClick={() => goTo(page - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <span className="hidden min-w-[84px] text-center text-sm tabular-nums text-foreground sm:inline">
                Page {page} / {totalPages}
              </span>
              <Button
                variant="glass"
                size="icon-round"
                disabled={page >= totalPages}
                onClick={() => goTo(page + 1)}
                aria-label="Next page"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
