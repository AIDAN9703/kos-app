import { InquiryScreen } from "@/features/inquiries/components/InquiryScreen";

export default async function InquiryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <InquiryScreen portal="admin" inquiryId={id} />;
}
