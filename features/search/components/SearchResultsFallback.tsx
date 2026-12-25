"use client";

import Link from "next/link";

import { useSearchURL } from "@/features/search/hooks/useSearchURL";
import type { Place } from "@/features/search/lib/places";
import { Button } from "@/shared/components/ui/button";

/** The search found nothing: a way back to every boat, the places that have some, and a way to ask KOS. */
export default function SearchResultsFallback({ places }: { places: Place[] }) {
  const { searchParams, clearSearchParams } = useSearchURL();
  const filtered = [...searchParams.keys()].some((key) => !["page", "map", "sort"].includes(key));

  return (
    <div className="py-16 text-center">
      <h2 className="text-xl font-semibold text-primary">No boats match that search</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        Try fewer filters{places.length > 0 ? " or one of these places" : ""}. You can also{" "}
        {/* The home page's request form. */}
        <Link href="/#request-to-book" className="font-medium text-primary underline">
          send us a request
        </Link>{" "}
        and we&apos;ll reply within 24 hours.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {filtered ? (
          <Button size="chip" onClick={clearSearchParams}>
            Clear all filters
          </Button>
        ) : null}
        {places.map((place) => (
          <Button key={place.href} asChild variant="secondary" size="chip">
            <Link href={place.href}>{place.label}</Link>
          </Button>
        ))}
      </div>
    </div>
  );
}
