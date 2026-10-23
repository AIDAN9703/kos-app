import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { can, getSession } from "@/shared/lib/utils/auth-utils";
import { getAssignableStaff } from "@/features/trips/trips-board.data";
import { listInquiries } from "../inquiries.data";
import { inboxSearchParamsCache, toInboxFilters } from "./inbox-search-params";
import { InquiriesInbox } from "./InquiriesInbox";
import { InquiriesPagination, InquiriesToolbar } from "./InquiriesToolbar";
import { LogInquiryButton, LogInquirySheet } from "./LogInquirySheet";

/**
 * The inquiry inbox, for the admin area and the broker portal (rule 5): every
 * question from the website, the marketplaces and the team, newest first. A
 * broker sees their own and the unassigned ones; admins see all and assign.
 */
export async function InquiriesScreen({
  portal,
  searchParams,
}: {
  portal: "admin" | "broker";
  searchParams: Promise<SearchParams>;
}) {
  const params = await inboxSearchParamsCache.parse(searchParams);
  const filters = toInboxFilters(params);
  const session = await getSession();
  const viewerId = session?.user.id ?? "";
  const canAssign = portal === "admin" && session !== null && can(session.user, { inquiry: ["assign"] });
  const basePath = portal === "admin" ? "/admin/inquiries" : "/brokers/inquiries";
  const now = new Date();

  const [result, staff] = await Promise.all([
    listInquiries(filters),
    canAssign ? getAssignableStaff() : Promise.resolve([]),
  ]);

  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader title="Inquiries" actions={<LogInquiryButton />} />
            <InquiriesToolbar staff={staff} />
          </>
        }
        pagination={<InquiriesPagination total={result.total} page={filters.page} limit={filters.pageSize} />}
      >
        <InquiriesInbox
          rows={result.rows}
          basePath={basePath}
          viewerId={viewerId}
          staff={staff}
          canAssign={canAssign}
          now={now}
        />
      </AdminListShell>
      <LogInquirySheet basePath={basePath} staff={staff} viewerId={viewerId} />
    </GlassPage>
  );
}
