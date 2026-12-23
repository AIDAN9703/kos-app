import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { getContactSummary, listMarketingContacts } from "@/features/marketing/marketing.data";
import { contactSearchParamsCache } from "@/features/marketing/searchParams";
import { CheckUnsubscribesButton } from "@/features/marketing/components/CheckUnsubscribesButton";
import { ContactsPagination } from "@/features/marketing/components/ContactsPagination";
import { ContactsTable } from "@/features/marketing/components/ContactsTable";
import { ContactsToolbar } from "@/features/marketing/components/ContactsToolbar";
import { ImportContactsSheet } from "@/features/marketing/components/ImportContactsSheet";
import { SyncContactsButton } from "@/features/marketing/components/SyncContactsButton";
import { SectionFrame } from "@/shared/admin/components/section-frame/SectionFrame";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { ADMIN_MARKETING_AREA } from "@/shared/lib/constants/navigation-data";
import { resolveAdminListPagination } from "@/shared/admin/list-pagination";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Mailing list · Marketing · Admin" };

/**
 * Marketing > Mailing list: the marketing email list, everyone who agreed to
 * marketing email or unsubscribed, with when and how they agreed. Search,
 * which contacts and which list (each with its subscribed count), then
 * Import CSV, Sync and Check unsubscribes. Campaigns send to it; its numbers
 * sit beside them on Campaigns. The old links (People's ?list=email,
 * Marketing > Contacts) come here with their filters.
 */
export default async function MailingListPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.mailingList);
  const contacts = await contactSearchParamsCache.parse(searchParams);
  // A ?page= or ?limit= out of range is brought back in rather than failing the page.
  const { page, limit } = resolveAdminListPagination(contacts);
  // A longer ?search= or ?source= is cut rather than failing the page.
  const search = contacts.search.trim().slice(0, 200) || undefined;
  const list = contacts.source?.slice(0, 120) || null;
  const [summary, result] = await Promise.all([
    getContactSummary(),
    listMarketingContacts({ search, list, filter: contacts.filter, page, limit }),
  ]);

  return (
    <GlassPage fill>
      <SectionFrame area={ADMIN_MARKETING_AREA} fill>
        <AdminListShell
          toolbar={
            <>
              <GlassHeader title="Mailing list" />
              <ContactsToolbar
                lists={summary.lists}
                actions={
                  <>
                    <ImportContactsSheet />
                    <SyncContactsButton pending={summary.pending} />
                    <CheckUnsubscribesButton />
                  </>
                }
              />
            </>
          }
          pagination={
            <ContactsPagination
              totalCount={result.totalCount}
              totalPages={Math.max(1, Math.ceil(result.totalCount / limit))}
              page={page}
              limit={limit}
            />
          }
        >
          <ContactsTable
            contacts={result.contacts}
            filtered={Boolean(search || list || contacts.filter)}
          />
        </AdminListShell>
      </SectionFrame>
    </GlassPage>
  );
}
