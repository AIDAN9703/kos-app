"use client";

import { useQueryStates } from "nuqs";
import { AdminListPagination } from "@/shared/admin/components/AdminListPagination";
import { peopleSearchParams } from "../searchParams";

export function PeoplePagination({
  total,
  page,
  limit,
}: {
  total: number;
  page: number;
  limit: number;
}) {
  const [, setFilters] = useQueryStates(peopleSearchParams, {
    shallow: false,
    clearOnDefault: true,
  });
  return (
    <AdminListPagination
      totalCount={total}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      page={page}
      limit={limit}
      entityLabel="people"
      entityLabelOne="person"
      onPageChange={(next) => void setFilters({ page: next })}
      onLimitChange={(next) => void setFilters({ limit: next, page: 1 })}
    />
  );
}
