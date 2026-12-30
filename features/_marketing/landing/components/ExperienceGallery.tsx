"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { cn } from "@/shared/lib/utils/general-utils";

/** The ways to spend a day out, each with the page that sells it. Photos: Unsplash (free licence). */
const EXPERIENCES = [
  {
    title: "Sandbar days",
    line: "Anchor down in waist-deep water and stay as long as you like.",
    image: "/images/home/experience-sandbar.jpg",
    alt: "Boats anchored off a white sand beach in turquoise water, seen from above",
    focus: "40% 50%",
    href: "/experiences/sand-bar",
  },
  {
    title: "Watersports",
    line: "Jet skis, wakeboards, paddleboards: add what the group wants.",
    image: "/images/home/experience-watersports.jpg",
    alt: "A rider throwing up spray on a jet ski off a green coast",
    focus: "38% 60%",
    href: "/experiences/watersports",
  },
  {
    title: "Sunset cruises",
    line: "Golden hour, seen from the bow.",
    image: "/images/home/experience-sunset.jpg",
    alt: "A boat heading out across the water under a blazing orange sunset",
    focus: "50% 55%",
    href: "/experiences/sunset-cruises",
  },
  {
    title: "Special events",
    line: "Birthdays, bachelorettes and client days, on deck and after dark.",
    image: "/images/home/experience-events.jpg",
    alt: "Friends on deck raising their glasses together",
    focus: "50% 50%",
    href: "/experiences/special-events",
  },
  {
    title: "A week away",
    line: "Whole weeks in the Bahamas and beyond.",
    image: "/images/home/experience-week-away.jpg",
    alt: "A yacht at anchor in turquoise water off a wooded shore",
    focus: "45% 55%",
    href: "/experiences/term-charters",
  },
];

/**
 * The home page's experiences, under the featured boats: the ways to spend a
 * day out, as a strip of photos. One is always open; on a desktop, pointing
 * at another opens that one instead. On a phone the strip swipes. Each photo
 * links to its experience.
 */
export default function ExperienceGallery() {
  const [open, setOpen] = useState(0);

  return (
    <section className="py-10 sm:py-16">
      <div className="mx-auto mb-5 flex w-full max-w-[1200px] items-end justify-between gap-6 px-4 sm:mb-6 sm:px-8">
        <div>
          <h2 className="text-2xl leading-tight font-bold text-primary sm:text-4xl">
            Ways to spend the day
          </h2>
          <p className="max-w-md text-sm font-light text-foreground sm:text-base">
            Pick one and tell us what you have in mind
          </p>
        </div>
        <Link
          href="/experiences"
          className="shrink-0 text-sm font-semibold text-primary underline underline-offset-4 sm:text-base"
        >
          All experiences
        </Link>
      </div>
      <ul className="hide-scrollbar flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 sm:scroll-px-8 sm:px-8 lg:mx-auto lg:h-[30rem] lg:w-full lg:max-w-[1200px] lg:snap-none lg:overflow-visible">
        {EXPERIENCES.map((experience, index) => {
          const active = index === open;
          return (
            <li
              key={experience.title}
              onMouseEnter={() => setOpen(index)}
              onFocus={() => setOpen(index)}
              className={cn(
                "w-[78vw] max-w-[340px] shrink-0 snap-start",
                "lg:w-auto lg:max-w-none lg:min-w-0 lg:shrink lg:basis-0 lg:transition-[flex-grow] lg:duration-700 lg:ease-[cubic-bezier(0.22,1,0.36,1)]",
                active ? "lg:grow-[3.4]" : "lg:grow"
              )}
            >
              <Link
                href={experience.href}
                className="relative block aspect-[3/4] overflow-hidden rounded-3xl bg-primary/10 outline-offset-4 lg:aspect-auto lg:h-full"
              >
                <Image
                  src={experience.image}
                  alt={experience.alt}
                  fill
                  sizes="(min-width: 1024px) 640px, 340px"
                  className={cn(
                    "object-cover transition-transform duration-[1200ms] ease-out",
                    active ? "lg:scale-100" : "lg:scale-110"
                  )}
                  style={{ objectPosition: experience.focus }}
                />
                <div
                  aria-hidden
                  className="absolute inset-0 bg-linear-to-t from-black/75 via-black/5 to-transparent"
                />
                <div className="absolute inset-x-0 bottom-0 p-5 text-white sm:p-7">
                  <h3
                    className={cn(
                      "font-black tracking-tight transition-[font-size] duration-500",
                      active ? "text-2xl lg:text-4xl" : "text-2xl lg:text-xl"
                    )}
                  >
                    {experience.title}
                  </h3>
                  {/* On a desktop only the open photo carries its line. */}
                  <p
                    className={cn(
                      "mt-2 text-sm leading-6 text-white/85 lg:w-[24rem] lg:text-base lg:transition-[max-height,opacity] lg:duration-500",
                      active ? "lg:max-h-24 lg:opacity-100 lg:delay-200" : "lg:max-h-0 lg:opacity-0"
                    )}
                  >
                    {experience.line}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
