import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { getPublicBoat } from "@/features/boats/boat.data";
import { OfferLine } from "@/features/offers/components/public/OfferLine";
import { getMyOffer } from "@/features/offers/my-offer.data";
import { getBoatBookingOptions, quoteBoatPrice } from "@/features/payments/checkout.data";
import { BookingNavbar } from "@/features/trips/components/book/BookingNavbar";
import { BookTripClient } from "@/features/trips/components/book/BookTripClient";
import { TripSummary } from "@/features/trips/components/book/TripSummary";
import { rateEndsAt } from "@/features/trips/domain/booking-time";
import { getSession } from "@/shared/lib/utils/auth-utils";

export const metadata: Metadata = { title: "Book your charter" };

type Query = Record<"start" | "end" | "guests" | "code", string | string[] | undefined>;

/** A time from the link, or null when it isn't one. */
function dateOf(value: Query[keyof Query]): Date | null {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : null;
}

/**
 * The booking page: Instant Book, or a request to book, for the time picked
 * on the boat page (?start=&end=&guests=). Without a time, or for a boat that
 * can't be booked online, it's back to the boat page (asking a question there
 * needs no account, rule 2.2). A visitor who isn't signed in sees the page all
 * the same: its last step takes their name, email and phone number and signs them up there
 * (proxy.ts lets this one page through).
 *
 * A visitor's code fills itself in: the one in the link (?code=, kept through
 * Google's sign-in), else the one the slim line at the top is about (the code
 * from an /offer link, or an offer shown on the website).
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

  // Who's booking (nobody yet, for a visitor) and their code, then the price
  // with it, and whether the time is free and fits the boat's rules.
  const [session, { line, retryCode }] = await Promise.all([
    getSession(),
    getMyOffer().catch((error) => {
      console.error("Couldn't read the visitor's offer", error);
      return { line: null, retryCode: null };
    }),
  ]);
  const typed = typeof query.code === "string" && query.code.trim() ? query.code : null;
  const quote = await quoteBoatPrice({
    boatId: boat.id,
    startsAt,
    endsAt,
    guestCount: guests,
    offerCode: typed ?? line?.code,
  }).catch(() => null);
  if (!quote) redirect(boatHref);

  // One that only filled itself in, and doesn't work here, isn't an error to show in the box: the
  // line says what it's for, or that it's over. Unless signing in is all it needs.
  const needsSignIn = quote.offer?.ok === false && quote.offer.reason === "SIGN_IN";
  const quiet = quote.offer?.ok === false && typed === null && !needsSignIn;

  const title = boat.displayTitle || boat.name;
  // The picked length in the boat page's words, when it's one of the boat's lengths.
  const length = options.rates.find(
    (rate) => rateEndsAt(startsAt, rate, options.timezone).getTime() === endsAt.getTime()
  )?.label;

  return (
    <>
      <BookingNavbar />
      {line && !needsSignIn ? <OfferLine line={line} /> : null}
      <main className="mx-auto max-w-[1120px] px-4 pt-6 pb-16 md:px-8 md:pt-10">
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
          initialQuote={quiet ? { ...quote, offer: null } : quote}
          retryCode={retryCode}
          user={
            session
              ? {
                  email: session.user.email,
                  emailVerified: session.user.emailVerified,
                  named: Boolean(session.user.firstName?.trim()),
                  hasPhone: Boolean(session.user.phoneNumber?.trim()),
                }
              : null
          }
        >
          <TripSummary
            boat={{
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
