import type { SearchParams } from "nuqs/server";
import { listCustomers } from "@/features/customers/customers.data";
import { customerSearchParamsCache } from "@/features/customers/components/customers-search-params";
import {
  CustomersPagination,
  CustomersTable,
  CustomersToolbar,
} from "@/features/customers/components/CustomersTable";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

/** Everyone KOS deals with, account or not: guests, people who asked, corporate clients (rule 2.1). */
export default async function CustomersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const { search, page, limit } = await customerSearchParamsCache.parse(searchParams);
  const pageSize = Math.min(100, Math.max(1, limit));
  // listCustomers takes up to 200 characters; a longer ?search= is cut rather than failing the page.
  const text = search.trim().slice(0, 200) || undefined;
  const result = await listCustomers({ text, page: Math.max(1, page), pageSize });

  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader title="Customers" />
            <CustomersToolbar />
          </>
        }
        pagination={<CustomersPagination total={result.total} page={Math.max(1, page)} limit={pageSize} />}
      >
        <CustomersTable
          customers={result.rows.map((c) => ({
            id: c.id,
            name: c.name,
            email: c.email,
            phone: c.phone,
            company: c.company,
            source: c.source,
            userId: c.userId,
            updatedAt: c.updatedAt,
          }))}
        />
      </AdminListShell>
    </GlassPage>
  );
}
