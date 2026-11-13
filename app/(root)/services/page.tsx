import { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/shared/components/ui/button";
import { CONTACT_EMAIL, PHONE_DISPLAY, PHONE_HREF } from "@/features/_marketing/services/contact";

export const metadata: Metadata = {
  title: "Owner Services",
  description:
    "Comprehensive yacht and boat services including charter management, yacht management, sales and brokerage, term charters and dock management in Miami.",
};

// Force static generation - this page has no dynamic content
export const dynamic = "force-static";

/* On a tablet the first tile runs full width and the rest pair up beneath
   it; on a desktop the first two sit side by side and the other three sit
   three across beneath them. */
const SERVICES = [
  {
    title: "Charter management",
    description: "Your boat earns while you're ashore, with our team running the day charters.",
    image: "/images/services/charter-management.jpg",
    href: "/services/charter-management",
    span: "sm:col-span-2 lg:col-span-3",
  },
  {
    title: "Yacht management",
    description: "Complete care and maintenance for owners who want peace of mind.",
    image: "/images/services/yacht-management.jpg",
    href: "/services/yacht-management",
    span: "lg:col-span-3",
  },
  {
    title: "Sales and brokerage",
    description: "Expert guidance and professional representation for buying or selling a boat.",
    image: "/images/services/yacht-sales.jpg",
    href: "/services/sales",
    span: "lg:col-span-2",
  },
  {
    title: "Term charters",
    description: "Multi-day charters on your yacht, from a weekend to a month, run by our team.",
    image: "/images/services/term-charter.png",
    href: "/services/term-charters",
    span: "lg:col-span-2",
  },
  {
    title: "Dock management",
    description: "Professional management for private docks and marina facilities.",
    image: "/images/services/dock-management.jpg",
    href: "/services/dock-management",
    span: "lg:col-span-2",
  },
];

/* Owner services index: an opener with a square photo, the services as
   photo tiles, and a navy band to close. */
export default function ServicesPage() {
  return (
    <div className="w-full">
      {/* Opener: statement, lede and actions left; photo right */}
      <section className="py-8 sm:py-16">
        <div className="mx-auto grid w-full max-w-[1200px] grid-cols-1 items-center gap-8 px-4 sm:px-8 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-7">
            <h1 className="text-balance font-display text-4xl leading-[1.08] font-black tracking-tight text-primary sm:text-5xl">
              Every service your boat needs, from one team.
            </h1>
            <p className="text-pretty mt-6 max-w-xl text-xl leading-snug font-medium text-primary sm:text-2xl">
              From charter and yacht management to sales and dock care, KOS Yachts looks after your
              boat so you can enjoy owning it.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild className="rounded-full px-7">
                <Link href="/faq#contact">Talk to our team</Link>
              </Button>
              <Button asChild variant="secondary" className="rounded-full px-7">
                <Link href="/list-your-boat">List your boat</Link>
              </Button>
            </div>
          </div>
          <div className="relative aspect-square overflow-hidden rounded-card bg-muted lg:col-span-5">
            <Image
              src="/images/services/charter-management2.jpg"
              alt="A yacht under way, seen from above"
              fill
              priority
              quality={90}
              sizes="(max-width: 1024px) 100vw, 460px"
              className="object-cover"
            />
          </div>
        </div>
      </section>

      {/* The services as photo tiles */}
      <section className="pb-8 sm:pb-16">
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-8">
          <h2 className="text-balance border-t border-border pt-8 text-3xl leading-[1.08] font-black tracking-tight text-primary sm:pt-14 sm:text-4xl">
            How we can help
          </h2>
          <ul className="mt-8 grid grid-cols-1 gap-x-6 gap-y-10 sm:mt-10 sm:grid-cols-2 lg:grid-cols-6">
            {SERVICES.map((service) => (
              <li key={service.href} className={service.span}>
                <Link
                  href={service.href}
                  aria-labelledby={`${service.href.slice(1).replaceAll("/", "-")}-title`}
                  className="group block rounded-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:outline-none"
                >
                  <div className="relative aspect-[4/3] overflow-hidden rounded-card bg-muted">
                    <Image
                      src={service.image}
                      alt=""
                      fill
                      quality={85}
                      sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 560px"
                      className="object-cover"
                    />
                  </div>
                  <h3
                    id={`${service.href.slice(1).replaceAll("/", "-")}-title`}
                    className="mt-4 text-xl font-semibold text-primary decoration-1 underline-offset-4 group-hover:underline"
                  >
                    {service.title}
                  </h3>
                  <p className="text-pretty mt-1.5 text-body leading-7 text-muted-foreground">
                    {service.description}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The ask: navy band, statement and contact left, gold button right */}
      <section className="relative w-full overflow-hidden bg-primary py-16">
        <div
          aria-hidden
          className="pointer-events-none absolute right-[12%] -bottom-16 h-60 w-60 opacity-[0.07] select-none sm:-bottom-20 sm:h-[22rem] sm:w-[22rem]"
        >
          <Image
            src="/icons/transparent-white-logo.webp"
            alt=""
            fill
            sizes="352px"
            className="object-contain"
            draggable={false}
          />
        </div>
        <div className="relative mx-auto flex w-full max-w-[1200px] flex-col gap-8 px-4 sm:px-8 lg:flex-row lg:items-center lg:justify-between lg:gap-12">
          <div className="max-w-xl">
            <h2 className="text-balance text-3xl leading-[1.08] font-black tracking-tight text-white sm:text-4xl">
              Let&apos;s talk about your boat.
            </h2>
            <p className="text-pretty mt-3 text-body leading-7 text-white/75">
              Tell our team what you need, and we&apos;ll walk you through the right service.
            </p>
            <p className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-meta text-white/75">
              <a href={`mailto:${CONTACT_EMAIL}`} className="transition-colors hover:text-white">
                {CONTACT_EMAIL}
              </a>
              <a href={PHONE_HREF} className="transition-colors hover:text-white">
                {PHONE_DISPLAY}
              </a>
            </p>
          </div>
          <Button
            asChild
            className="shrink-0 rounded-full bg-gold px-7 text-dark-bg hover:bg-gold-glow"
          >
            <Link href="/faq#contact">Talk to our team</Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
