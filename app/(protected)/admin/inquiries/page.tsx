import { redirect } from "next/navigation";

/**
 * Inquiries are Leads now, under the Trips pill (PORTALS 3.4). Old links and
 * bookmarks keep their query string: filters, a page, ?log=true.
 */
export default async function InquiriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) query.append(key, v);
  }
  const qs = query.toString();
  redirect(qs ? `/admin/trips/leads?${qs}` : "/admin/trips/leads");
}
