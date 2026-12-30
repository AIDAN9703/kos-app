import type { Metadata } from "next";

import { CONTACT_EMAIL, PHONE_DISPLAY, PHONE_HREF } from "@/features/_marketing/services/contact";

// Nothing here changes per request.
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "Help & FAQ",
  description:
    "Answers to the questions guests ask most about chartering with KOS Yachts: booking, what's included, paying, weather and cancellations.",
};

interface Faq {
  question: string;
  answer: string;
  /** An answer that's a short list of steps, shown under the answer's first line. */
  steps?: { title: string; text: string }[];
}

/** The questions, grouped the way people look for them. The anchor is the group's link. */
const GROUPS: { anchor: string; title: string; faqs: Faq[] }[] = [
  {
    anchor: "booking",
    title: "Booking",
    faqs: [
      {
        question: "Why KOS Yachts?",
        answer:
          "KOS Yachts combines luxury service with operational excellence. We're not just a charter company: we're a full-service yacht management firm that handles every detail, from bookings to maintenance, with care and professionalism.",
      },
      {
        question: "How does the process work?",
        answer: "Three steps, and our team is with you for each one.",
        steps: [
          {
            title: "Choose your yacht",
            text: "Browse our fleet or tell us what you're looking for. We'll help you find the right fit for your occasion, group size and budget.",
          },
          {
            title: "Customize and confirm",
            text: "Work with our team to tailor your experience. Once the details are set, you'll receive a quote and secure your date with a deposit.",
          },
          {
            title: "Sail and enjoy",
            text: "We'll send all trip info 48 hours prior. Show up, step aboard and enjoy the day. Our crew handles the rest.",
          },
        ],
      },
      {
        question: "How far ahead should we book?",
        answer:
          "We recommend booking at least 2 to 3 weeks in advance for peak season (holidays and summer months). We can often accommodate last-minute bookings, subject to availability.",
      },
      {
        question: "Can we do a multi-day trip?",
        answer:
          "Absolutely. We can help find a boat for any budget or length of trip, whether you're looking for a weekend getaway or an extended luxury charter.",
      },
    ],
  },
  {
    anchor: "on-board",
    title: "On board",
    faqs: [
      {
        question: "What do your yachts and boats include?",
        answer:
          "All of our packages include the vessel, captain and crew selection, ice and water. Every package is either all in (the price on the site is all inclusive) or plus gratuity (gratuity is additional and is paid to the crew directly). Please read the description of each boat.",
      },
      {
        question: "Is captain selection included?",
        answer:
          "In accordance with Coast Guard regulations, our team will provide a list of possible crew for your charter prior to onboarding. All our captains are licensed and experienced professionals.",
      },
      {
        question: "Can we take more than 13 people?",
        answer:
          "For most charters, the Coast Guard allows a maximum of 13 passengers in your party. There are two ways to have more than 13 people on the water: book one boat with a larger capacity (usually a pontoon, catamaran or large yacht), or book two vessels and tie them together when safely anchored.",
      },
      {
        question: "Do you provide catering?",
        answer:
          "We can arrange catering through our preferred partners. Options range from casual snacks and drinks to full gourmet dining. Tell our team what you have in mind when you book.",
      },
      {
        question: "Do your boats have safety equipment?",
        answer:
          "Yes. All of our vessels are Coast Guard compliant, with all safety equipment and legal documents. Safety is our top priority.",
      },
    ],
  },
  {
    anchor: "payment-and-weather",
    title: "Payment and weather",
    faqs: [
      {
        question: "Can we pay with a credit card?",
        answer:
          "Yes. We accept all major credit cards, including Visa, Mastercard, American Express and Discover.",
      },
      {
        question: "What is your cancellation policy?",
        answer:
          "In unsafe conditions (high winds, lightning and the like) we will work with your group to reschedule or refund. In unfavorable conditions (cloudy, light rain) most charters still take place. Our team will always work with you.",
      },
      {
        question: "What happens in bad weather?",
        answer:
          "If the weather is deemed unsafe by our captain or the Coast Guard, we will work with you to reschedule your charter for another date, or provide a full refund under our weather policy.",
      },
    ],
  },
];

/** The same questions for search engines (schema.org FAQPage). */
const structuredData = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: GROUPS.flatMap((group) => group.faqs).map((faq) => ({
    "@type": "Question",
    name: faq.question,
    acceptedAnswer: {
      "@type": "Answer",
      text: [faq.answer, ...(faq.steps ?? []).map((s) => `${s.title}: ${s.text}`)].join(" "),
    },
  })),
};

const label = "text-[11px] font-semibold tracking-[0.22em] uppercase";

/**
 * Help: the common questions in three groups, each a hairline list that
 * opens one answer at a time, then how to reach the team (#contact, where
 * every "contact us" link on the site lands). There's no contact form: a
 * question the page doesn't answer comes in by phone or email.
 */
export default function FAQPage() {
  return (
    <div className="w-full bg-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />

      <div className="mx-auto grid w-full max-w-[1200px] grid-cols-1 gap-10 px-4 py-10 sm:px-8 sm:py-16 lg:grid-cols-12 lg:gap-16">
        <header className="lg:sticky lg:top-[calc(var(--header-h)+2.5rem)] lg:col-span-4 lg:self-start">
          <h1 className="text-4xl leading-[1.05] font-black tracking-tight text-primary sm:text-5xl">
            Questions, answered.
          </h1>
          <nav aria-label="Help topics" className="mt-8">
            <ul className="flex flex-wrap gap-2 lg:flex-col lg:gap-0 lg:border-l lg:border-border">
              {[
                ...GROUPS.map((g) => ({ anchor: g.anchor, title: g.title })),
                { anchor: "contact", title: "Contact us" },
              ].map((item) => (
                <li key={item.anchor}>
                  <a
                    href={`#${item.anchor}`}
                    className="inline-flex items-center text-foreground transition-colors max-lg:h-9 max-lg:rounded-full max-lg:bg-secondary max-lg:px-4 max-lg:text-sm max-lg:font-medium max-lg:hover:bg-secondary-hover lg:py-2 lg:pl-5 lg:text-[15px] lg:text-slate-600 lg:hover:text-primary"
                  >
                    {item.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </header>

        <div className="space-y-12 lg:col-span-8">
          {GROUPS.map((group) => (
            <section
              key={group.anchor}
              id={group.anchor}
              aria-labelledby={`${group.anchor}-title`}
              className="scroll-mt-[calc(var(--header-h)+2rem)]"
            >
              <h2 id={`${group.anchor}-title`} className={`${label} text-muted-foreground`}>
                {group.title}
              </h2>
              <div className="mt-3 divide-y divide-border border-y border-border">
                {group.faqs.map((faq) => (
                  // One name for every question: opening one closes the last.
                  <details key={faq.question} name="faq" className="group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 outline-none focus-visible:ring-2 focus-visible:ring-primary/40 [&::-webkit-details-marker]:hidden">
                      <h3 className="text-base font-semibold text-primary sm:text-lg">
                        {faq.question}
                      </h3>
                      {/* A plus that turns into a minus. */}
                      <span aria-hidden className="relative size-3.5 shrink-0 text-primary/70">
                        <span className="absolute top-1/2 left-0 h-0.5 w-full -translate-y-1/2 rounded-full bg-current" />
                        <span className="absolute top-0 left-1/2 h-full w-0.5 -translate-x-1/2 rounded-full bg-current transition-transform duration-200 group-open:scale-y-0" />
                      </span>
                    </summary>
                    <div className="pr-8 pb-6 text-[15px] leading-7 text-slate-600 sm:pr-12 sm:text-base">
                      <p>{faq.answer}</p>
                      {faq.steps ? (
                        <ol className="mt-4 space-y-3">
                          {faq.steps.map((step, i) => (
                            <li key={step.title} className="flex gap-4">
                              <span className="w-4 shrink-0 font-semibold text-primary tabular-nums">
                                {i + 1}
                              </span>
                              <span>
                                <span className="font-semibold text-primary">{step.title}.</span>{" "}
                                {step.text}
                              </span>
                            </li>
                          ))}
                        </ol>
                      ) : null}
                    </div>
                  </details>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      {/* ── Reach the team ── */}
      <section
        id="contact"
        aria-labelledby="contact-title"
        className="scroll-mt-[var(--header-h)] bg-primary py-16"
      >
        <div className="mx-auto grid w-full max-w-[1200px] grid-cols-1 gap-10 px-4 sm:px-8 lg:grid-cols-12 lg:items-end lg:gap-16">
          <div className="lg:col-span-4">
            <h2
              id="contact-title"
              className="text-3xl leading-tight font-bold tracking-tight text-white sm:text-4xl"
            >
              Still have a question?
            </h2>
            <p className="mt-3 text-base text-white/70">We reply within 24 hours.</p>
          </div>
          <dl className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:col-span-8">
            <div className="border-l border-white/15 pl-5">
              <dt className={`${label} text-gold-glow`}>Call or text</dt>
              <dd className="mt-2">
                <a
                  href={PHONE_HREF}
                  className="text-xl font-semibold text-white underline-offset-4 transition-colors hover:underline sm:text-2xl"
                >
                  {PHONE_DISPLAY}
                </a>
              </dd>
            </div>
            <div className="border-l border-white/15 pl-5">
              <dt className={`${label} text-gold-glow`}>Email</dt>
              <dd className="mt-2">
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="text-xl font-semibold break-words text-white underline-offset-4 transition-colors hover:underline sm:text-2xl"
                >
                  {CONTACT_EMAIL}
                </a>
              </dd>
            </div>
          </dl>
        </div>
      </section>
    </div>
  );
}
