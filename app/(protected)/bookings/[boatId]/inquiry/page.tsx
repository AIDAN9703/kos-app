import { redirect } from "next/navigation";

/**
 * The old request page. Requests and Instant Book share the booking page
 * now (it reads the boat's own setting), so old links land there with their
 * picked time.
 */
export default async function OldBoatInquiryPage({
  params,
  searchParams,
}: {
  params: Promise<{ boatId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ boatId }, query] = await Promise.all([params, searchParams]);
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") next.set(key, value);
  }
  redirect(`/bookings/${boatId}/details${next.size > 0 ? `?${next.toString()}` : ""}`);
}
