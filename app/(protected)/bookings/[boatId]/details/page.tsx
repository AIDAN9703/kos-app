import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { requireSessionFor } from "@/features/auth/sign-in-redirect";
import { getPublicBoat } from "@/features/boats/boat.data";
import { getBoatBookingOptions, quoteBoatPrice } from "@/features/payments/checkout.data";
import { BookingNavbar } from "@/features/trips/components/book/BookingNavbar";
import { BookTripClient } from "@/features/trips/components/book/BookTripClient";
import { TripSummary } from "@/features/trips/components/book/TripSummary";
import { bookingHref, rateEndsAt } from "@/features/trips/domain/booking-time";
import { Button } from "@/shared/components/ui/button";

export const metadata: Metadata = { title: "Book your charter" };

type Query = Record<"start" | "end" | "guests", string | string[] | undefined>;

/** A time from the link, or null when it isn't one. */
function dateOf(value: Query[keyof Query]): Date | null {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/**
 * The booking page: Instant Book, or a request to book, for the time picked
 * on the boat page (?start=&end=&guests=). Without a time, or for a boat that
 * can't be booked online, it's back to the boat page (asking a question there
 * needs no account, rule 2.2). A signed-out visitor signs in and comes back.
 */
export default async function BookingDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ boatId: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ boatId }, query] = await Promise.all([params, searchParams]);
  const [boat, options] = await Promise.all([getPublicBoat(boatId), getBoatBookingOptions(boatId)]);
  if (!boat) notFound();
  const boatHref = `/boats/${boat.id}`;

  const startsAt = dateOf(query.start);
  const endsAt = dateOf(query.end);
  if (!options?.bookable || !startsAt || !endsAt) redirect(boatHref);
  const guests = Math.min(
    Math.max(1, Number.parseInt(String(query.guests), 10) || 1),
    Math.max(1, options.capacity)
  );

  const { user } = await requireSessionFor(bookingHref(boat.id, { startsAt, endsAt, guests }));

  // The price, and whether the time is free and fits the boat's rules.
  const quote = await quoteBoatPrice({
    boatId: boat.id,
    startsAt,
    endsAt,
    guestCount: guests,
  }).catch(() => null);
  if (!quote) redirect(boatHref);

  const title = boat.displayTitle || boat.name;
  // The picked length in the boat page's words, when it's one of the boat's lengths.
  const length = options.rates.find(
    (rate) => rateEndsAt(startsAt, rate, options.timezone).getTime() === endsAt.getTime()
  )?.label;

  return (
    <>
      <BookingNavbar />
      <main className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 md:px-8 md:pt-10">
        <div className="flex items-center gap-1">
          <Button asChild variant="ghost" size="icon" className="-ml-3">
            <Link href={boatHref} aria-label={`Back to ${title}`}>
              <ChevronLeft aria-hidden />
            </Link>
          </Button>
          <h1 className="text-display font-semibold text-foreground">
            {quote.instantBook ? "Complete your charter" : "Request to book"}
          </h1>
        </div>

        <BookTripClient
          boat={{
            id: boat.id,
            href: boatHref,
            addOns: boat.boatAddOns.map((addOn) => ({
              addOnId: addOn.addOnId,
              name: addOn.name,
              priceCents: addOn.priceCents,
              isComplimentary: addOn.isComplimentary,
            })),
          }}
          initialQuote={quote}
          user={{ email: user.email, emailVerified: user.emailVerified }}
        >
          <TripSummary
            boat={{
              href: boatHref,
              title,
              image: boat.mainImage,
              location: boat.locationLabel,
            }}
            startsAt={startsAt}
            endsAt={endsAt}
            timezone={quote.timezone}
            length={length}
            guests={guests}
          />
        </BookTripClient>
      </main>
    </>
  );
}
