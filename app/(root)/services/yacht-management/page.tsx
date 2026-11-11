import { Metadata } from "next";
import { ServicePageTemplate } from "@/features/_marketing/services/components";

export const metadata: Metadata = {
  title: "Yacht Management Services",
  description:
    "Professional yacht management services to protect and maintain your luxury vessel investment.",
};

// Force static generation - this page has no dynamic content
export const dynamic = "force-static";

export default function YachtManagementPage() {
  return (
    <ServicePageTemplate
      name="Yacht management"
      title="Your yacht, kept in pristine condition."
      description="Crew, maintenance, paperwork and finances, managed by KOS Yachts for owners who want peace of mind."
      heroImage="/images/services/yacht-management.jpg"
      secondaryImage="/images/services/yacht-management2.jpg"
      features={[
        {
          title: "Crew management",
          description:
            "Recruiting, training and managing qualified crew suited to your yacht's needs.",
        },
        {
          title: "Technical management",
          description:
            "Regular maintenance, inspections and repairs by certified technicians, so your yacht runs at its best.",
        },
        {
          title: "Financial administration",
          description: "Budget planning, expense tracking and detailed financial reporting.",
        },
        {
          title: "Compliance and documentation",
          description:
            "The registrations, certifications, permits and regulatory compliance your vessel needs.",
        },
        {
          title: "Owner representation",
          description:
            "We act for you during maintenance, repairs and inspections, so your interests are protected.",
        },
      ]}
      faqItems={[
        {
          question: "What size yachts do you manage?",
          answer:
            "Yachts from 40 feet to over 200 feet. We scale and tailor the service to each vessel's size and complexity.",
        },
        {
          question: "Do you provide crew training?",
          answer:
            "Yes. We recruit, place and train crew so they keep the highest standards of service and safety.",
        },
        {
          question: "Can you manage yachts in international waters?",
          answer:
            "Yes. Our global network lets us manage vessels worldwide, handling international regulations, documentation and local requirements wherever your yacht travels.",
        },
        {
          question: "How often will I receive reports on my yacht?",
          answer:
            "Monthly financial and maintenance reports are standard, with emergency notifications as needed. We can adjust how often and how detailed they are.",
        },
      ]}
    />
  );
}
