import { SegmentedNav } from "@/shared/admin/filters";
import { listInquiries } from "@/features/inquiries/inquiries.data";

export const TRIPS_PATH = "/admin/trips";
export const LEADS_PATH = "/admin/trips/leads";

/**
 * Trips · Leads, at the top of the admin board and the leads list. Leads
 * live under the Trips pill until wave 2 makes them the first lane of the
 * board (PORTALS 9.2). The count is the open leads (New and Replied).
 */
export async function TripsLeadsSwitch({ active }: { active: "trips" | "leads" }) {
  const { total } = await listInquiries({ status: ["NEW", "REPLIED"], page: 1, pageSize: 1 });
  return (
    <SegmentedNav
      label="Trips or leads"
      activeHref={active === "trips" ? TRIPS_PATH : LEADS_PATH}
      links={[
        { href: TRIPS_PATH, label: "Trips" },
        { href: LEADS_PATH, label: total > 0 ? `Leads · ${total} open` : "Leads" },
      ]}
    />
  );
}
