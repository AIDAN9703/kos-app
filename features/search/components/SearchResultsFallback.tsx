"use client";

import Link from "next/link";

import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import { Button } from "@/shared/components/ui/button";
import { navigationData } from "@/shared/lib/constants/navigation-data";

/* The same destinations the site's menu and footer link, each with its
   area, so a place offered here searches that place. */
const PLACES = (
  navigationData.main
    .find((item) => item.label === "Explore")
    ?.sections?.find((section) => section.title === "Locations")?.items ?? []
).slice(0, 4);

/** The search found nothing: a way back to every boat, and a few places to try. */
export default function SearchResultsFallback() {
  const { searchParams, clearSearchParams } = useSearchURL();
  const filtered = [...searchParams.keys()].some((key) => !["page", "map", "sort"].includes(key));

  return (
    <div className="py-16 text-center">
      <h2 className="text-xl font-semibold text-primary">No boats match that search</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        Try fewer filters, or one of these places.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {filtered ? (
          <Button size="chip" onClick={clearSearchParams}>
            Clear all filters
          </Button>
        ) : null}
        {PLACES.map((place) => (
          <Button key={place.href} asChild variant="secondary" size="chip">
            <Link href={place.href}>{place.label}</Link>
          </Button>
        ))}
      </div>
    </div>
  );
}
