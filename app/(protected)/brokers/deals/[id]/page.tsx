import { notFound, redirect } from "next/navigation";
import { pageError } from "@/features/trips/components/trip-page/page-errors";
import { resolveLegacyAdminLink } from "@/features/trips/trip.data";

/** An old deal link: the trip (or inquiry) it became, in the broker portal. */
export default async function LegacyBrokerDealPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const target = await resolveLegacyAdminLink(id, "broker").catch(
    pageError(`/brokers/deals/${id}`)
  );
  if (!target) notFound();
  redirect(target);
}
