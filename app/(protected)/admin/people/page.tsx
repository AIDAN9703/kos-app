import type { Metadata } from "next";
import type { SearchParams } from "nuqs/server";
import { getContactSummary, listMarketingContacts } from "@/features/marketing/marketing.data";
import { contactSearchParamsCache } from "@/features/marketing/searchParams";
import { ContactsPagination } from "@/features/marketing/components/ContactsPagination";
import { ContactsTable } from "@/features/marketing/components/ContactsTable";
import { ContactsToolbar } from "@/features/marketing/components/ContactsToolbar";
import { ImportContactsSheet } from "@/features/marketing/components/ImportContactsSheet";
import { SyncContactsButton } from "@/features/marketing/components/SyncContactsButton";
import { AddPersonSheet } from "@/features/people/components/AddPersonSheet";
import { PeoplePagination } from "@/features/people/components/PeoplePagination";
import { PeopleTable } from "@/features/people/components/PeopleTable";
import { PeopleToolbar } from "@/features/people/components/PeopleToolbar";
import { peopleFiltersFor } from "@/features/people/domain/people";
import { getAddPersonChoices, listPeoplePage } from "@/features/people/people.data";
import { peopleSearchParamsCache } from "@/features/people/searchParams";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassPage } from "@/shared/admin/components/glass";
import { resolveAdminListPagination } from "@/shared/admin/list-pagination";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "People · Admin" };

/**
 * People (PORTALS 9.6): everyone KOS deals with, one row per person; the
 * Owners pill lists the owner records (the businesses KOS pays) instead.
 * Pills by role, filters, and ?list=email for the marketing email list
 * (consent and list membership).
 */
export default async function PeoplePage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const params = await peopleSearchParamsCache.parse(searchParams);

  if (params.list === "email") {
    await requirePage(...ADMIN_PAGE_ACCESS.emailList);
    const contacts = await contactSearchParamsCache.parse(searchParams);
    // A ?page= or ?limit= out of range is brought back in rather than failing the page.
    const { page, limit } = resolveAdminListPagination(contacts);
    const [addable, summary, result] = await Promise.all([
      getAddPersonChoices(),
      getContactSummary(),
      // A longer ?search= or ?source= is cut rather than failing the page.
      listMarketingContacts({
        search: contacts.search.trim().slice(0, 200) || undefined,
        list: contacts.source?.slice(0, 120) || null,
        filter: contacts.filter,
        page,
        limit,
      }),
    ]);
    return (
      <GlassPage fill>
        <AdminListShell
          toolbar={
            <>
              <PeopleToolbar canAdd={addable !== null} />
              <ContactsToolbar
                lists={summary.lists.map((l) => l.source)}
                actions={
                  <>
                    <ImportContactsSheet />
                    <SyncContactsButton pending={summary.pending} />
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
          <ContactsTable contacts={result.contacts} />
        </AdminListShell>
        {addable ? <AddPersonSheet can={addable} /> : null}
      </GlassPage>
    );
  }

  await requirePage(...ADMIN_PAGE_ACCESS.people);
  // Only the filters the pill uses (the toolbar shows no others), so nothing hidden narrows the list.
  const only = peopleFiltersFor(params.role).filter((key) => params[key]);
  const { page, limit } = resolveAdminListPagination(params);
  const text = params.search.trim().slice(0, 200) || undefined;
  const [addable, list] = await Promise.all([
    getAddPersonChoices(),
    listPeoplePage({ text, pill: params.role, only, page, pageSize: limit }),
  ]);

  return (
    <GlassPage fill>
      <AdminListShell
        toolbar={<PeopleToolbar canAdd={addable !== null} />}
        pagination={
          <PeoplePagination
            total={list.total}
            page={list.page}
            limit={list.pageSize}
            pill={list.pill}
          />
        }
      >
        <PeopleTable
          rows={list.rows}
          pill={list.pill}
          now={list.now}
          money={list.money}
          searching={Boolean(text) || only.length > 0}
        />
      </AdminListShell>
      {addable ? <AddPersonSheet can={addable} /> : null}
    </GlassPage>
  );
}
