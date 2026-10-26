import { InquiryScreen } from "@/features/inquiries/components/InquiryScreen";

/** One lead: what they asked, who they are, the activity, and Start a trip. */
export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InquiryScreen portal="admin" inquiryId={id} />;
}
