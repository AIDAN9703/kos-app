import type { SearchParams } from "nuqs/server";
import { AdminListShell } from "@/shared/admin/components/AdminListShell";
import { GlassHeader, GlassPage } from "@/shared/admin/components/glass";
import { can, getSession } from "@/shared/lib/utils/auth-utils";
import { getRegionChoices } from "@/features/settings/regions.data";
import { LEADS_PATH, TripsLeadsSwitch } from "@/features/trips/components/board/TripsLeadsSwitch";
import { getAssignableStaff } from "@/features/trips/trips-board.data";
import { listInquiries } from "../inquiries.data";
import { inboxSearchParamsCache, toInboxFilters } from "./inbox-search-params";
import { InquiriesInbox } from "./InquiriesInbox";
import { InquiriesPagination, InquiriesToolbar } from "./InquiriesToolbar";
import { LogInquiryButton, LogInquirySheet } from "./LogInquirySheet";

/**
 * The leads list, for the admin area and the broker portal (rule 5): every
 * question from the website, the marketplaces and the team, newest first. A
 * broker sees their own and the unassigned ones; admins see all and assign.
 * The admin list sits under the Trips pill (/admin/trips/leads) with the
 * Trips · Leads switch; the broker's stays at /brokers/inquiries.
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
  const basePath = portal === "admin" ? LEADS_PATH : "/brokers/inquiries";
  const now = new Date();

  const [result, staff, regions] = await Promise.all([
    listInquiries(filters),
    canAssign ? getAssignableStaff() : Promise.resolve([]),
    getRegionChoices(),
  ]);

  return (
    <GlassPage fill compact>
      <AdminListShell
        toolbar={
          <>
            <GlassHeader
              title={portal === "admin" ? "Trips" : "Leads"}
              actions={
                <>
                  {portal === "admin" ? <TripsLeadsSwitch active="leads" /> : null}
                  <LogInquiryButton />
                </>
              }
            />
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
      <LogInquirySheet basePath={basePath} staff={staff} viewerId={viewerId} regions={regions} />
    </GlassPage>
  );
}
