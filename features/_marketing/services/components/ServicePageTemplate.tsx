import Image from "next/image";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { Button } from "@/shared/components/ui/button";
import { PHONE_DISPLAY, PHONE_HREF } from "@/features/_marketing/services/contact";

export interface ServicePageProps {
  /** The service's name, shown in the gold line above the statement. */
  name: string;
  /** The hero statement, a short sentence. */
  title: string;
  /** One or two sentences: the page's lede. */
  description: string;
  heroImage: string;
  /** Which part of the hero photo stays in frame; centred by default. */
  heroPosition?: string;
  /** The photo beside the lede: 4:3 on narrow screens, square beside the text. */
  secondaryImage: string;
  features: { title: string; description: string }[];
  faqItems?: { question: string; answer: string }[];
  /** Offers List your boat as the alternative in the closing band. */
  offerListing?: boolean;
}

/* One owner-service page: photo hero with the statement bottom-left, the
   lede beside a photo, what's included as hairline rows, questions as a
   quiet list, and a navy band to close. */
export function ServicePageTemplate({
  name,
  title,
  description,
  heroImage,
  heroPosition = "object-center",
  secondaryImage,
  features,
  faqItems = [],
  offerListing = false,
}: ServicePageProps) {
  return (
    <div className="w-full">
      {/* Photo hero, statement bottom-left */}
      <section className="relative h-[62vh] min-h-[440px] w-full overflow-hidden lg:h-[68vh]">
        <Image
          src={heroImage}
          alt=""
          fill
          priority
          quality={90}
          sizes="100vw"
          className={`object-cover ${heroPosition}`}
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-linear-to-t from-black/70 via-black/25 to-black/10"
        />
        <div className="absolute inset-x-0 bottom-0">
          <div className="mx-auto w-full max-w-[1200px] px-4 pb-10 sm:px-8 sm:pb-14">
            <div className="flex items-center gap-3">
              <span aria-hidden className="h-px w-8 shrink-0 bg-gold" />
              <p className="text-caption font-semibold tracking-[0.28em] text-white uppercase text-shadow-sm">
                {name}
              </p>
              <span aria-hidden className="hidden h-px w-8 shrink-0 bg-gold sm:block" />
            </div>
            <h1 className="text-balance mt-4 max-w-3xl font-display text-4xl leading-[1.05] font-black tracking-tight text-white text-shadow-lg sm:text-5xl md:text-6xl">
              {title}
            </h1>
          </div>
        </div>
      </section>

      {/* Lede and the first ask beside a photo */}
      <section className="py-8 sm:py-16">
        <div className="mx-auto grid w-full max-w-[1200px] grid-cols-1 items-center gap-10 px-4 sm:px-8 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-7">
            <p className="text-pretty text-xl leading-snug font-medium text-primary sm:text-2xl">
              {description}
            </p>
            <div className="mt-8">
              <Button asChild className="w-full rounded-full px-7 sm:w-auto">
                <Link href="/faq#contact">Talk to our team</Link>
              </Button>
            </div>
          </div>

          <div className="relative aspect-[4/3] overflow-hidden rounded-card bg-muted lg:col-span-5 lg:aspect-square">
            <Image
              src={secondaryImage}
              alt=""
              fill
              quality={90}
              sizes="(max-width: 1024px) 100vw, 460px"
              className="object-cover"
            />
          </div>
        </div>
      </section>

      {/* What's included: a title and its description on each hairline row */}
      <section className="pb-8 sm:pb-16">
        <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-8">
          <h2 className="text-balance border-t border-border pt-8 text-3xl leading-[1.08] font-black tracking-tight text-primary sm:pt-14 sm:text-4xl">
            What&apos;s included
          </h2>
          <ul className="mt-6 divide-y divide-border border-y border-border sm:mt-10">
            {features.map((feature) => (
              <li
                key={feature.title}
                className="grid grid-cols-1 gap-x-10 gap-y-1.5 py-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:py-6"
              >
                <h3 className="text-lead font-semibold text-primary">{feature.title}</h3>
                <p className="text-pretty text-body leading-7 text-muted-foreground">
                  {feature.description}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Questions: heading left, quiet disclosure rows right */}
      {faqItems.length > 0 && (
        <section className="pb-8 sm:pb-16">
          <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-8">
            <div className="grid grid-cols-1 gap-8 border-t border-border pt-8 sm:pt-14 lg:grid-cols-12 lg:gap-16">
              <div className="lg:col-span-4">
                <h2 className="text-balance text-3xl leading-[1.08] font-black tracking-tight text-primary sm:text-4xl">
                  Common questions
                </h2>
                <p className="text-pretty mt-4 text-body leading-7 text-muted-foreground">
                  Still wondering about something? Call{" "}
                  <a
                    href={PHONE_HREF}
                    className="font-semibold whitespace-nowrap text-primary underline-offset-4 hover:underline"
                  >
                    {PHONE_DISPLAY}
                  </a>{" "}
                  or{" "}
                  <Link
                    href="/faq#contact"
                    className="font-semibold text-primary underline-offset-4 hover:underline"
                  >
                    send us a message
                  </Link>
                  .
                </p>
              </div>
              <div className="divide-y divide-border border-y border-border lg:col-span-8">
                {faqItems.map((item) => (
                  <details key={item.question} className="group">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 rounded-control py-5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                      <span className="text-lead font-semibold text-primary">{item.question}</span>
                      <ChevronDown
                        aria-hidden
                        strokeWidth={1.75}
                        className="size-5 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                      />
                    </summary>
                    <p className="text-pretty pr-11 pb-6 text-body leading-7 text-muted-foreground">
                      {item.answer}
                    </p>
                  </details>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* The ask: navy band, statement left, gold button right */}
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
              Tell us what you need.
            </h2>
            <p className="text-pretty mt-3 text-body leading-7 text-white/75">
              We&apos;ll walk you through how it works, what&apos;s included and what it costs.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
            <Button asChild className="rounded-full bg-gold px-7 text-dark-bg hover:bg-gold-glow">
              <Link href="/faq#contact">Talk to our team</Link>
            </Button>
            <Button
              asChild
              variant="secondary"
              className="rounded-full bg-white/10 px-7 text-white hover:bg-white/20"
            >
              {offerListing ? (
                <Link href="/list-your-boat">List your boat</Link>
              ) : (
                <a href={PHONE_HREF}>Call {PHONE_DISPLAY}</a>
              )}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
