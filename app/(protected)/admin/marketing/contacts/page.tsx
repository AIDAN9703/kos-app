import type { SearchParams } from "nuqs/server";
import { getContactSummary, listMarketingContacts } from "@/features/marketing/marketing.data";
import { contactSearchParamsCache } from "@/features/marketing/searchParams";
import { MarketingTabs } from "@/features/marketing/components/MarketingTabs";
import { MarketingNumbers } from "@/features/marketing/components/MarketingNumbers";
import { ContactsToolbar } from "@/features/marketing/components/ContactsToolbar";
import { ContactsTable } from "@/features/marketing/components/ContactsTable";
import { ContactsPagination } from "@/features/marketing/components/ContactsPagination";
import { ImportContactsSheet } from "@/features/marketing/components/ImportContactsSheet";
import { SyncContactsButton } from "@/features/marketing/components/SyncContactsButton";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";

/** The marketing list: customers who agreed to marketing email, or unsubscribed (rule 14.2). */
export default async function MarketingContactsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const { search, list, filter, page, limit } = await contactSearchParamsCache.parse(searchParams);
  const pageSize = Math.min(200, Math.max(1, limit));
  const [summary, result] = await Promise.all([
    getContactSummary(),
    // A longer ?search= or ?list= is cut rather than failing the page.
    listMarketingContacts({
      search: search.trim().slice(0, 200) || undefined,
      list: list?.slice(0, 120) || null,
      filter,
      page: Math.max(1, page),
      limit: pageSize,
    }),
  ]);
  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader
              title="Marketing"
              actions={
                <>
                  <ImportContactsSheet />
                  <SyncContactsButton pending={summary.pending} />
                </>
              }
            />
            <div className="flex flex-col gap-4 pb-4">
              <MarketingTabs />
              <MarketingNumbers summary={summary} />
            </div>
            <ContactsToolbar lists={summary.lists.map((l) => l.source)} />
          </>
        }
        pagination={
          <ContactsPagination
            totalCount={result.totalCount}
            totalPages={Math.max(1, Math.ceil(result.totalCount / pageSize))}
            page={Math.max(1, page)}
            limit={pageSize}
          />
        }
      >
        <ContactsTable contacts={result.contacts} />
      </AdminListShell>
    </GlassPage>
  );
}
