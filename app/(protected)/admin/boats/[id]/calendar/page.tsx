import { redirect } from "next/navigation";

/**
 * The boat's calendar is a block on its boat page now (PORTALS wave 3). A
 * `month` (2026-11) is kept for the block's month.
 */
export default async function BoatCalendarRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, { month }] = await Promise.all([params, searchParams]);
  const query = typeof month === "string" && month.trim() ? `?month=${encodeURIComponent(month.trim())}` : "";
  redirect(`/admin/boats/${encodeURIComponent(id)}${query}#calendar`);
}
