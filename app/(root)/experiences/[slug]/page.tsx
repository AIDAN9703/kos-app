import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ExperiencePage } from "@/features/_marketing/experiences/components/ExperiencePage";
import { EXPERIENCES } from "@/features/_marketing/experiences/experiences";
import { getTermCharterBoats } from "@/features/boats/boat.data";
import type { BoatCard } from "@/features/boats/boat.types";

/** One page per experience, built ahead of time; any other address is not found. */
export const dynamicParams = false;

export function generateStaticParams() {
  return EXPERIENCES.map(({ slug }) => ({ slug }));
}

interface Props {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const experience = EXPERIENCES.find((e) => e.slug === slug);
  return experience ? { title: experience.name, description: experience.lede } : {};
}

export default async function ExperienceRoute({ params }: Props) {
  const { slug } = await params;
  const experience = EXPERIENCES.find((e) => e.slug === slug);
  if (!experience) notFound();
  // The boats staff marked for term charters; the page stands without them.
  const boats =
    slug === "term-charters"
      ? await getTermCharterBoats().catch((error): BoatCard[] => {
          console.error("Couldn't load the term charter boats:", error);
          return [];
        })
      : [];
  return <ExperiencePage experience={experience} boats={boats} />;
}
