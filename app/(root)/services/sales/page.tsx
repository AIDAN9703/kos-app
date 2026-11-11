import { Metadata } from "next";
import { ServicePageTemplate } from "@/features/_marketing/services/components";

export const metadata: Metadata = {
  title: "Sales and Brokerage",
  description:
    "Boat and yacht sales and brokerage: KOS Yachts values, markets and negotiates for you, through to closing.",
};

// Force static generation - this page has no dynamic content
export const dynamic = "force-static";

export default function SalesPage() {
  return (
    <ServicePageTemplate
      name="Sales and brokerage"
      title="Buy or sell with an expert beside you."
      description="KOS Yachts values, markets and negotiates for you, and handles every step through to closing."
      heroImage="/images/services/yacht-sales.jpg"
      secondaryImage="/images/services/sales.webp"
      features={[
        {
          title: "Vessel valuation",
          description:
            "Market analysis and appraisal to set the right listing price, or the right offer.",
        },
        {
          title: "Global marketing",
          description: "High-quality photography, virtual tours and listings on premium platforms.",
        },
        {
          title: "Buyer representation",
          description:
            "Vessel search, market analysis, survey coordination and negotiation support for buyers.",
        },
        {
          title: "Seller representation",
          description:
            "Marketing strategy, qualified buyer screening and negotiation support for sellers.",
        },
        {
          title: "Transaction management",
          description:
            "Paperwork, surveys, sea trials and closing, handled for a smooth transaction.",
        },
      ]}
      faqItems={[
        {
          question: "How long does it typically take to sell a vessel?",
          answer:
            "Market conditions vary, but the vessels we market sell in 45 days on average, against an industry average of 90+ days.",
        },
        {
          question: "Do you handle international sales and purchases?",
          answer:
            "Yes. We have extensive experience with international transactions, including import and export regulations, foreign documentation and currency exchange.",
        },
        {
          question: "What makes KOS Yachts different from other brokers?",
          answer:
            "Deep market knowledge, premium marketing, a global network of qualified buyers and a full-service approach. Together they mean faster sales at better prices.",
        },
        {
          question: "Do you help with financing for boat purchases?",
          answer:
            "Yes. We partner with marine lending specialists who offer competitive rates and can guide you through financing.",
        },
      ]}
    />
  );
}
