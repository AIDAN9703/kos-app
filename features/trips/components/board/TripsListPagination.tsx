"use client";

import { useQueryStates } from "nuqs";
import { pipelineSearchParams } from "@/features/pipeline/pipeline.searchParams";
import { AdminListPagination } from "@/shared/admin/components/AdminListPagination";

/** The trips table's pages (the Leads table above has none). */
export function TripsListPagination({
  total,
  page,
  limit,
}: {
  total: number;
  page: number;
  limit: number;
}) {
  const [, setFilters] = useQueryStates(pipelineSearchParams, {
    shallow: false,
    clearOnDefault: true,
  });
  return (
    <AdminListPagination
      totalCount={total}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      page={page}
      limit={limit}
      entityLabel="trips"
      entityLabelOne="trip"
      onPageChange={(next) => void setFilters({ page: next })}
      onLimitChange={(next) => void setFilters({ limit: next, page: 1 })}
    />
  );
}
