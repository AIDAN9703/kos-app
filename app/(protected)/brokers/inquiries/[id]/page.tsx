import { redirect } from "next/navigation";

/** An old broker lead link (emails, alerts): the lead under Trips (PORTALS 5.2). */
export default async function BrokerInquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/brokers/trips/leads/${encodeURIComponent(id)}`);
}
