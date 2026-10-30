import type { Metadata } from "next";
import { LeadFaceScreen } from "@/features/inquiries/components/LeadFaceScreen";
import { getInquiryPage } from "@/features/inquiries/inquiries.data";

/** "Lead · Aidan Alexander · Broker portal": the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const lead = await getInquiryPage(id).catch(() => null);
  return { title: lead ? `Lead · ${lead.customerName} · Broker portal` : "Lead · Broker portal" };
}

/** The broker's lead (PORTALS 5.2): their own, or an unassigned one to answer; anyone else's is "not found". */
export default async function BrokerLeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <LeadFaceScreen portal="broker" inquiryId={id} reply={query.reply === "1"} />;
}
