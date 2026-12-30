import type { Metadata } from "next";

import { ExperienceLink } from "@/features/_marketing/experiences/components/ExperiencePage";
import { EXPERIENCES } from "@/features/_marketing/experiences/experiences";

export const metadata: Metadata = {
  title: "Experiences",
  description:
    "Sandbar days, watersports, sunset cruises, special events, fishing and term charters. Pick one and tell us what you have in mind.",
};

// No data behind it: built once.
export const dynamic = "force-static";

/** Every experience as a photo, its name and one line, each linking to its page. */
export default function ExperiencesPage() {
  return (
    <div className="mx-auto w-full max-w-[1200px] px-4 py-10 sm:px-8 sm:py-16">
      <p className="text-[11px] font-semibold tracking-[0.22em] text-muted-foreground uppercase">
        Experiences
      </p>
      <h1 className="text-balance mt-3 max-w-3xl text-4xl leading-[1.05] font-black tracking-tight text-primary sm:text-5xl">
        Pick your kind of day.
      </h1>
      <p className="text-pretty mt-4 max-w-2xl text-lg font-medium text-primary sm:text-xl">
        Choose one, tell us the date and the group, and we&apos;ll reply within 24 hours with boats
        that fit.
      </p>
      <div className="mt-10 grid grid-cols-1 gap-x-6 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
        {EXPERIENCES.map((experience) => (
          <ExperienceLink key={experience.slug} experience={experience} line />
        ))}
      </div>
    </div>
  );
}
