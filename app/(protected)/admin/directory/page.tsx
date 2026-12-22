import type { Metadata } from "next";
import { redirect } from "next/navigation";
import type { SearchParams } from "nuqs/server";
import { AddPersonSheet } from "@/features/people/components/AddPersonSheet";
import { PeoplePagination } from "@/features/people/components/PeoplePagination";
import { PeopleTable } from "@/features/people/components/PeopleTable";
import { PeopleToolbar } from "@/features/people/components/PeopleToolbar";
import { movedOutOfDirectory } from "@/features/people/domain/old-addresses";
import { peopleFiltersFor } from "@/features/people/domain/people";
import { getAddPersonChoices, listPeoplePage } from "@/features/people/people.data";
import { peopleSearchParamsCache } from "@/features/people/searchParams";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassPage } from "@/shared/admin/components/glass";
import { resolveAdminListPagination } from "@/shared/admin/list-pagination";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Directory · Admin" };

/**
 * The Directory (PORTALS 9.6): everyone KOS deals with, one row per person;
 * the Owners pill lists the owner records (the businesses KOS pays) instead.
 * Pills by role and filters. The views that moved out keep their links: the
 * mailing list (?list=email) is Marketing > Mailing list, the old Staff pill
 * (?role=staff) Settings > Workspace members.
 */
export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  // The pills' parser drops what it doesn't know, so the moved views are read raw.
  const moved = movedOutOfDirectory(await searchParams);
  if (moved) redirect(moved);
  await requirePage(...ADMIN_PAGE_ACCESS.people);
  const params = await peopleSearchParamsCache.parse(searchParams);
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
