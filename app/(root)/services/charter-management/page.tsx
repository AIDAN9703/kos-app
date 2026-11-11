import { Metadata } from "next";
import { ServicePageTemplate } from "@/features/_marketing/services/components";

export const metadata: Metadata = {
  title: "Charter Management Services",
  description:
    "Charter management for boat and yacht owners: KOS Yachts runs day charters on your boat, from booking to clean-up.",
};

// Force static generation - this page has no dynamic content
export const dynamic = "force-static";

export default function CharterManagementPage() {
  return (
    <ServicePageTemplate
      name="Charter management"
      title="Your boat earns while you're ashore."
      description="KOS Yachts runs day charters on your boat, from booking to clean-up, and plans them around the days you want it for yourself."
      heroImage="/images/services/charter-management2.jpg"
      heroPosition="object-[center_10%]"
      secondaryImage="/images/services/charter-management.jpg"
      offerListing
      features={[
        {
          title: "Revenue optimization",
          description:
            "Marketing and dynamic pricing that keep your boat booked and earning throughout the year.",
        },
        {
          title: "Complete vessel care",
          description:
            "Maintenance, cleaning and repairs between charters, so your boat stays in pristine condition.",
        },
        {
          title: "Booking management",
          description:
            "Reservations, guest service and logistics, all handled so you don't have to think about the details.",
        },
        {
          title: "Financial reporting",
          description: "Detailed reports on your boat's bookings, revenue and performance.",
        },
        {
          title: "Insurance and compliance",
          description:
            "We keep the permits, licenses and insurance that legal charter operations require in order.",
        },
      ]}
      faqItems={[
        {
          question: "How much revenue can I expect?",
          answer:
            "It depends on your boat's type, size, location and the season. Our owners typically earn 15–40% more than with self-management or other services.",
        },
        {
          question: "Do I still get to use my own boat?",
          answer:
            "Yes. Reserve it for personal use any time with advance notice, and we'll plan charters around your schedule.",
        },
        {
          question: "Who handles maintenance and repairs?",
          answer:
            "Our team manages routine maintenance and coordinates repairs with trusted service providers. We handle the logistics so you don't have to.",
        },
        {
          question: "What percentage does KOS Yachts take?",
          answer:
            "Our commission is competitive and transparent, and we tailor it to the services you need and your boat. You'll get a detailed breakdown during your consultation.",
        },
      ]}
    />
  );
}
