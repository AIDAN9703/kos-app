import { LeadFaceScreen } from "@/features/inquiries/components/LeadFaceScreen";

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
