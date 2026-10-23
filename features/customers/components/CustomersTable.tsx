"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useQueryStates } from "nuqs";
import { createColumnHelper } from "@tanstack/react-table";
import { Contact } from "lucide-react";
import { AdminDataTable } from "@/shared/admin/components/AdminDataTable";
import { AdminListPagination } from "@/shared/admin/components/AdminListPagination";
import { CopyableText } from "@/shared/admin/components/CopyableText";
import { FilterSearch } from "@/shared/admin/filters";
import { formatPhoneNumberForDisplay } from "@/shared/lib/utils/general-utils";
import type { CustomerRow } from "../customer.types";
import { sourceLabel, teamDate } from "./customer-presentation";
import { customerSearchParams } from "./customers-search-params";

/** The list's row: what the table shows of a customer. */
export type CustomerListItem = Pick<
  CustomerRow,
  "id" | "name" | "email" | "phone" | "company" | "source" | "userId" | "updatedAt"
>;

const columnHelper = createColumnHelper<CustomerListItem>();

/** Everyone KOS deals with (rule 2.1). A row opens the customer, where their details are edited. */
export function CustomersTable({ customers }: { customers: CustomerListItem[] }) {
  const router = useRouter();

  const columns = useMemo(
    () => [
      columnHelper.accessor("name", {
        header: "Customer",
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-foreground">{row.original.name}</div>
            {row.original.company ? (
              <div className="truncate text-xs text-muted-foreground">{row.original.company}</div>
            ) : null}
          </div>
        ),
      }),
      columnHelper.accessor("email", {
        header: "Email",
        cell: (info) => {
          const email = info.getValue();
          return email ? (
            <CopyableText value={email} label="email" className="-ml-0.5 text-sm" />
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          );
        },
      }),
      columnHelper.accessor("phone", {
        header: "Phone",
        cell: (info) => {
          const phone = formatPhoneNumberForDisplay(info.getValue());
          return phone ? (
            <CopyableText value={phone} label="phone" className="-ml-0.5 text-sm" />
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          );
        },
      }),
      columnHelper.accessor("userId", {
        header: "Account",
        cell: (info) =>
          info.getValue() ? (
            <span className="inline-flex rounded-full bg-glass-inset px-2 py-0.5 text-[11px] font-medium text-foreground/85 ring-1 ring-inset ring-glass-border">
              Has an account
            </span>
          ) : (
            <span className="text-sm text-muted-foreground">—</span>
          ),
      }),
      columnHelper.accessor("source", {
        header: "Came from",
        cell: (info) => <span className="text-sm text-muted-foreground">{sourceLabel(info.getValue())}</span>,
      }),
      columnHelper.accessor("updatedAt", {
        header: "Last changed",
        cell: (info) => <span className="text-sm tabular-nums text-muted-foreground">{teamDate(info.getValue())}</span>,
      }),
    ],
    []
  );

  return (
    <AdminDataTable
      data={customers}
      columns={columns}
      onRowClick={(c) => router.push(`/admin/customers/${c.id}`)}
      emptyIcon={Contact}
      emptyTitle="No customers match"
      emptyDescription="Try a name, an email or a phone number."
    />
  );
}

/** The list's search. */
export function CustomersToolbar() {
  const [filters, setFilters] = useQueryStates(customerSearchParams, { clearOnDefault: true, shallow: false });
  return (
    <div className="flex flex-wrap items-center gap-3 pb-4">
      <FilterSearch
        value={filters.search}
        onChange={(search) => setFilters({ search, page: 1 })}
        placeholder="Search by name, email, phone or company…"
      />
    </div>
  );
}

export function CustomersPagination({ total, page, limit }: { total: number; page: number; limit: number }) {
  const [, setFilters] = useQueryStates(customerSearchParams, { shallow: false, clearOnDefault: true });
  return (
    <AdminListPagination
      totalCount={total}
      totalPages={Math.max(1, Math.ceil(total / limit))}
      page={page}
      limit={limit}
      entityLabel="customers"
      onPageChange={(next) => setFilters({ page: next })}
      onLimitChange={(next) => setFilters({ limit: next, page: 1 })}
    />
  );
}
