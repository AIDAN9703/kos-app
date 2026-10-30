"use client";

import { useQueryStates } from "nuqs";
import { AdminListPagination } from "@/shared/admin/components/AdminListPagination";
import type { PeoplePill } from "../domain/people";
import { peopleSearchParams } from "../searchParams";

/** What the pager counts on each pill: "4 owners", "12 captains and crew". */
const UNITS: Record<PeoplePill | "everyone", { many: string; one: string }> = {
  everyone: { many: "people", one: "person" },
  guest: { many: "guests", one: "guest" },
  owner: { many: "owners", one: "owner" },
  crew: { many: "captains and crew", one: "person" },
  broker: { many: "brokers", one: "broker" },
  staff: { many: "staff", one: "staff member" },
};

export function PeoplePagination({
  total,
  page,
  limit,
  pill,
}: {
  total: number;
  page: number;
  limit: number;
  pill: PeoplePill | null;
}) {
  const [, setFilters] = useQueryStates(peopleSearchParams, {
    shallow: false,
    clearOnDefault: true,
  });
  const unit = UNITS[pill ?? "everyone"];
  return (
    <AdminListPagination
      totalCount={total}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      page={page}
      limit={limit}
      entityLabel={unit.many}
      entityLabelOne={unit.one}
      onPageChange={(next) => void setFilters({ page: next })}
      onLimitChange={(next) => void setFilters({ limit: next, page: 1 })}
    />
  );
}
