import type { Metadata } from "next";
import { LeadFaceScreen } from "@/features/inquiries/components/LeadFaceScreen";
import { getInquiryPage } from "@/features/inquiries/inquiries.data";
import { ADMIN_PAGE_ACCESS } from "@/features/admin/page-access";
import { requirePage } from "@/shared/lib/utils/auth-utils";

/** "Lead · Aidan Alexander · Admin": the same read as the page (cached). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const lead = await getInquiryPage(id).catch(() => null);
  return { title: lead ? `Lead · ${lead.customerName} · Admin` : "Lead · Admin" };
}

/** One lead (PORTALS 9.3): the trip page's face for a question with no boat yet. ?reply=1 opens the reply box. */
export default async function LeadPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePage(...ADMIN_PAGE_ACCESS.lead);
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <LeadFaceScreen portal="admin" inquiryId={id} reply={query.reply === "1"} />;
}
