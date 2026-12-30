import Image from "next/image";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import {
  CHARTER_FACTS,
  EXPERIENCES,
  REQUEST_STEPS,
  type Experience,
} from "@/features/_marketing/experiences/experiences";
import { PHONE_DISPLAY, PHONE_HREF } from "@/features/_marketing/services/contact";
import type { BoatCard } from "@/features/boats/boat.types";
import BoatListingCard from "@/features/boats/components/BoatListingCard";
import { Card } from "@/shared/components/ui/card";
import ExperienceRequestForm from "./ExperienceRequestForm";

const h2 = "text-balance text-2xl leading-tight font-bold tracking-tight text-primary sm:text-3xl";

/** A photo and a name under it, linking to that experience. */
export function ExperienceLink({ experience, line }: { experience: Experience; line?: boolean }) {
  return (
    <Link
      href={`/experiences/${experience.slug}`}
      className="group block rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:outline-none"
    >
      <div className="relative aspect-[3/2] overflow-hidden rounded-xl bg-muted">
        <Image
          src={experience.image}
          alt={experience.alt}
          fill
          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 380px"
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          style={{ objectPosition: experience.focus }}
        />
      </div>
      <p className="mt-3 text-lead font-semibold text-foreground">{experience.name}</p>
      {line ? <p className="mt-0.5 text-body text-foreground">{experience.line}</p> : null}
    </Link>
  );
}

/**
 * One experience page: a photo hero with the statement bottom-left, then what
 * the day is like, how a request works and what every charter includes, with
 * the request form beside it (under the opening lines on a phone), and the
 * other experiences to close. `boats` adds a row of boats under it (the term
 * charters page's, which staff mark on the boat).
 */
export function ExperiencePage({
  experience,
  boats = [],
}: {
  experience: Experience;
  boats?: BoatCard[];
}) {
  const others = EXPERIENCES.filter((e) => e.slug !== experience.slug);
  return (
    <div className="w-full">
      <section className="relative h-[46vh] min-h-[340px] w-full overflow-hidden lg:h-[54vh]">
        <Image
          src={experience.image}
          alt={experience.alt}
          fill
          priority
          quality={90}
          sizes="100vw"
          className="object-cover"
          style={{ objectPosition: experience.focus }}
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-linear-to-t from-black/70 via-black/25 to-black/10"
        />
        <div className="absolute inset-x-0 bottom-0">
          <div className="mx-auto w-full max-w-[1200px] px-4 pb-8 sm:px-8 sm:pb-12">
            <div className="flex items-center gap-3">
              <span aria-hidden className="h-px w-8 shrink-0 bg-gold" />
              <p className="text-caption font-semibold tracking-[0.28em] text-white uppercase text-shadow-sm">
                {experience.name}
              </p>
              <span aria-hidden className="hidden h-px w-8 shrink-0 bg-gold sm:block" />
            </div>
            <h1 className="text-balance mt-4 max-w-3xl font-display text-4xl leading-[1.05] font-black tracking-tight text-white text-shadow-lg sm:text-5xl md:text-6xl">
              {experience.title}
            </h1>
          </div>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-[1200px] grid-cols-1 gap-x-16 gap-y-10 px-4 py-8 sm:px-8 sm:py-14 lg:grid-cols-12">
        <p className="text-pretty text-xl leading-snug font-medium text-primary sm:text-2xl lg:col-span-7">
          {experience.lede}
        </p>

        <aside
          id="request"
          className="scroll-mt-24 lg:sticky lg:top-24 lg:col-span-5 lg:col-start-8 lg:row-span-2 lg:row-start-1 lg:self-start"
        >
          <Card className="p-5 sm:p-6">
            <ExperienceRequestForm slug={experience.slug} form={experience.form} />
          </Card>
          <p className="mt-4 text-center text-meta text-foreground">
            Rather talk it through? Call{" "}
            <a href={PHONE_HREF} className="font-semibold whitespace-nowrap text-primary underline">
              {PHONE_DISPLAY}
            </a>
          </p>
        </aside>

        <div className="space-y-10 sm:space-y-14 lg:col-span-7">
          <ul className="divide-y divide-border border-y border-border">
            {experience.rows.map((row) => (
              <li
                key={row.title}
                className="grid grid-cols-1 gap-x-8 gap-y-1 py-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)]"
              >
                <h2 className="text-lead font-semibold text-primary">{row.title}</h2>
                <p className="text-pretty text-body leading-7 text-foreground">{row.text}</p>
              </li>
            ))}
          </ul>

          <section>
            <h2 className={h2}>How it works</h2>
            <ol className="mt-5 divide-y divide-border border-y border-border">
              {REQUEST_STEPS.map((step, i) => (
                <li key={step.title} className="flex gap-5 py-5">
                  <span className="w-5 shrink-0 text-lead font-semibold text-gold tabular-nums">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-lead font-semibold text-primary">{step.title}</h3>
                    <p className="text-pretty mt-1 text-body leading-7 text-foreground">
                      {step.text}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          <section>
            <h2 className={h2}>Good to know</h2>
            <div className="mt-5 divide-y divide-border border-y border-border">
              {CHARTER_FACTS.map((fact) => (
                <details key={fact.question} className="group">
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-6 rounded-control py-4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                    <span className="text-lead font-semibold text-primary">{fact.question}</span>
                    <ChevronDown
                      aria-hidden
                      strokeWidth={1.75}
                      className="size-5 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
                    />
                  </summary>
                  <p className="text-pretty pr-11 pb-5 text-body leading-7 text-foreground">
                    {fact.answer}
                  </p>
                </details>
              ))}
            </div>
            <p className="mt-4 text-body text-foreground">
              More in our{" "}
              <Link href="/faq" className="font-semibold text-primary underline">
                questions and answers
              </Link>
              .
            </p>
          </section>
        </div>
      </div>

      {boats.length > 0 ? (
        <section className="mx-auto w-full max-w-[1200px] px-4 pb-8 sm:px-8 sm:pb-14">
          <h2 className={`${h2} border-t border-border pt-8 sm:pt-12`}>
            Boats for {experience.name.toLowerCase()}
          </h2>
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {boats.map((boat) => (
              <BoatListingCard key={boat.id} boat={boat} showPrice={false} />
            ))}
          </div>
        </section>
      ) : null}

      <section className="mx-auto w-full max-w-[1200px] px-4 pb-12 sm:px-8 sm:pb-20">
        <div className="flex items-end justify-between gap-6 border-t border-border pt-8 sm:pt-12">
          <h2 className={h2}>More ways to spend the day</h2>
          <Link
            href="/boats/search"
            className="shrink-0 text-body font-semibold text-primary underline"
          >
            Browse all boats
          </Link>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-x-5 gap-y-8 lg:grid-cols-5">
          {others.map((other) => (
            <ExperienceLink key={other.slug} experience={other} />
          ))}
        </div>
      </section>
    </div>
  );
}
