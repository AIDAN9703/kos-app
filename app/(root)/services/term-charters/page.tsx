import { Metadata } from "next";
import { ServicePageTemplate } from "@/features/_marketing/services/components";

export const metadata: Metadata = {
  title: "Term Charters",
  description:
    "Put your yacht on multi-day term charters with KOS Yachts, with marketing, guest vetting and the voyage handled for you.",
};

// Force static generation - this page has no dynamic content
export const dynamic = "force-static";

export default function TermChartersPage() {
  return (
    <ServicePageTemplate
      name="Term charters"
      title="Your yacht, out on multi-day charters."
      description="Term charters run from a weekend to a month, with crew. KOS Yachts markets your yacht, vets the guests and runs the voyage, and you reserve it for yourself with advance notice."
      heroImage="/images/services/term-charter.png"
      secondaryImage="/images/services/term-charter2.jpg"
      offerListing
      features={[
        {
          title: "Revenue generation",
          description:
            "Professional charter management and marketing that turn your yacht from an expense into income.",
        },
        {
          title: "Complete management",
          description:
            "Guest services, cleaning and maintenance coordination, so the income comes without the hassle.",
        },
        {
          title: "Professional marketing",
          description:
            "Your yacht on our platform with professional photography and marketing aimed at high-quality charter guests.",
        },
        {
          title: "Vessel protection",
          description:
            "Comprehensive insurance and vetted guests keep your yacht protected while it earns.",
        },
        {
          title: "Owner flexibility",
          description:
            "Reserve your yacht any time with advance notice. It earns when you're not aboard and it's yours when you want it.",
        },
      ]}
      faqItems={[
        {
          question: "How much can I earn from chartering my yacht?",
          answer:
            "Earnings depend on your yacht's size, location, season and demand. Our partner owners typically see 20–40% annual returns on their investment, and we'll give you a detailed projection for your yacht during your first consultation.",
        },
        {
          question: "Can I still use my yacht for personal trips?",
          answer:
            "Yes. Reserve it for personal use any time with advance notice. Many owners use their yacht 2–3 months a year and charter it the rest of the time to offset ownership costs.",
        },
        {
          question: "What is KOS Yachts' commission and fee structure?",
          answer:
            "Our commission is competitive and transparent, typically 15–30% depending on the services included. You get a full breakdown of fees upfront, with no hidden costs, so you know exactly what you earn from each charter.",
        },
        {
          question: "Who is responsible for maintenance and repairs?",
          answer:
            "We coordinate routine maintenance between charters to keep your yacht in pristine condition. Major repairs are discussed with you first, and our preferred vendors offer competitive rates.",
        },
        {
          question: "What type of insurance is required?",
          answer:
            "Comprehensive charter insurance, which we can help arrange. It protects both you and your guests, and our marine insurance specialists help keep the rates competitive.",
        },
      ]}
    />
  );
}
