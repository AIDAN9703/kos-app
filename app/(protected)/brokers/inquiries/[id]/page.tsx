import { InquiryScreen } from "@/features/inquiries/components/InquiryScreen";

/** Their own inquiry, or an unassigned one to claim; anyone else's is "not found". */
export default async function BrokerInquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InquiryScreen portal="broker" inquiryId={id} />;
}
