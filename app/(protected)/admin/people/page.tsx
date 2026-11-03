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
  const addable = await getAddPersonChoices();

  if (params.list === "email") {
    const contacts = await contactSearchParamsCache.parse(searchParams);
    const pageSize = Math.min(100, Math.max(1, contacts.limit));
    const [summary, result] = await Promise.all([
      getContactSummary(),
      // A longer ?search= or ?source= is cut rather than failing the page.
      listMarketingContacts({
        search: contacts.search.trim().slice(0, 200) || undefined,
        list: contacts.source?.slice(0, 120) || null,
        filter: contacts.filter,
        page: Math.max(1, contacts.page),
        limit: pageSize,
      }),
    ]);
    return (
      <GlassPage fill>
        <AdminListShell
          toolbar={
            <>
              <PeopleToolbar />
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
              totalPages={Math.max(1, Math.ceil(result.totalCount / pageSize))}
              page={Math.max(1, contacts.page)}
              limit={pageSize}
            />
          }
        >
          <ContactsTable contacts={result.contacts} />
        </AdminListShell>
        <AddPersonSheet can={addable} />
      </GlassPage>
    );
  }

  // Only the filters the pill uses (the toolbar shows no others), so nothing hidden narrows the list.
  const only = peopleFiltersFor(params.role).filter((key) => params[key]);
  const pageSize = Math.min(100, Math.max(1, params.limit));
  const text = params.search.trim().slice(0, 200) || undefined;
  const list = await listPeoplePage({
    text,
    pill: params.role,
    only,
    page: Math.max(1, params.page),
    pageSize,
  });

  return (
    <GlassPage fill>
      <AdminListShell
        toolbar={<PeopleToolbar />}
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
          searching={Boolean(text) || only.length > 0}
        />
      </AdminListShell>
      <AddPersonSheet can={addable} />
    </GlassPage>
  );
}
