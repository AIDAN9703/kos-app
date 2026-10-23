"use client";

import { useQueryStates } from "nuqs";
import { AdminListPagination } from "@/shared/admin/components/AdminListPagination";
import { boardSearchParams } from "../../board.searchParams";

/** The board's pages (adapted from the old AdminBookingTablePagination). */
export function TripsBoardPagination({ total, page, limit }: { total: number; page: number; limit: number }) {
  const [, setFilters] = useQueryStates(boardSearchParams, { shallow: false, clearOnDefault: true });
  return (
    <AdminListPagination
      totalCount={total}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      page={page}
      limit={limit}
      entityLabel="trips"
      onPageChange={(next) => setFilters({ page: next })}
      onLimitChange={(next) => setFilters({ limit: next, page: 1 })}
    />
  );
}
