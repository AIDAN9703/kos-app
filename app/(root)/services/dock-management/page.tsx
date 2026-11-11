import { Metadata } from "next";
import { ServicePageTemplate } from "@/features/_marketing/services/components";

export const metadata: Metadata = {
  title: "Dock Management Services",
  description:
    "Professional dock and marina management services for property owners and associations.",
};

// Force static generation - this page has no dynamic content
export const dynamic = "force-static";

export default function DockManagementPage() {
  return (
    <ServicePageTemplate
      name="Dock management"
      title="Docks and marinas, professionally run."
      description="KOS Yachts manages private docks, marinas and waterfront properties: upkeep, access, tenants and emergencies."
      heroImage="/images/services/dock-management.jpg"
      secondaryImage="/images/boats/aerial4.jpg"
      features={[
        {
          title: "Infrastructure maintenance",
          description:
            "Regular inspection and upkeep of docks, pilings, electrical systems and water connections, for safety and reliability.",
        },
        {
          title: "Access control",
          description:
            "Key cards, security cameras and gate monitoring, so only authorized people get in.",
        },
        {
          title: "Tenant management",
          description:
            "Slip rentals, contracts, billing and tenant communication for marina property owners.",
        },
        {
          title: "Emergency response",
          description:
            "24/7 monitoring and rapid response for weather events, security incidents and vessel emergencies.",
        },
        {
          title: "Environmental compliance",
          description:
            "Operations that meet environmental regulations, with proper waste management and pollution prevention.",
        },
      ]}
      faqItems={[
        {
          question: "What size properties do you manage?",
          answer:
            "Everything from private residential docks to large commercial marinas with hundreds of slips. The service scales to each property's needs.",
        },
        {
          question: "How do you handle slip rentals and tenant management?",
          answer:
            "We handle the whole process: marketing vacancies, screening tenants, contracts, billing, collections and ongoing communication.",
        },
        {
          question: "What maintenance services are included?",
          answer:
            "Regular inspections, cleaning, electrical checks, plumbing maintenance, structural evaluations and a prompt response to any reported issue.",
        },
        {
          question: "Do you provide security for the properties?",
          answer:
            "Yes. Access control systems, surveillance cameras, regular security patrols and emergency response protocols.",
        },
      ]}
    />
  );
}
