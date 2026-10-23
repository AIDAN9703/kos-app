import { notFound, redirect } from "next/navigation";

import { signInHref } from "@/features/auth/sign-in-redirect";
import { getPublicBoat } from "@/features/boats/boat.data";
import { getBoatBookingOptions, quoteBoatPrice } from "@/features/payments/checkout.data";
import { rateEndsAt } from "@/features/trips/components/book/booking-time";
import { BookTripClient } from "@/features/trips/components/book/BookTripClient";
import type { BoatQuote } from "@/features/trips/my-trips.types";
import { getSession } from "@/shared/lib/utils/auth-utils";

type Query = Record<string, string | string[] | undefined>;

function one(query: Query, key: string): string | undefined {
  const value = query[key];
  return typeof value === "string" ? value : undefined;
}

function dateOf(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** ?addOns=[{"addOnId":"…","quantity":2}], read loosely. */
function addOnsOf(value: string | undefined): { addOnId: string; quantity: number }[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((a) => a as { addOnId?: unknown; quantity?: unknown })
      .filter((a) => typeof a.addOnId === "string" && Number.isSafeInteger(a.quantity))
      .map((a) => ({ addOnId: a.addOnId as string, quantity: a.quantity as number }))
      .filter((a) => a.quantity > 0);
  } catch {
    return [];
  }
}

/**
 * The booking page: Instant Book, or a request to book, for the time picked on
 * the boat page (?start=&end=&guests=&addOns=). Links from before the rebuild
 * carried ?startDateTime=&pricingTierId=&numberOfPassengers=: a tier id is now
 * the rate's id, so they still work. A boat that can't be booked online goes
 * to its page first (asking a question there needs no account, rule 2.2);
 * then a signed-out visitor signs in and comes back here.
 */
export default async function BookingDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ boatId: string }>;
  searchParams: Promise<Query>;
}) {
  const [{ boatId }, query] = await Promise.all([params, searchParams]);
  const [options, boat] = await Promise.all([getBoatBookingOptions(boatId), getPublicBoat(boatId)]);
  if (!boat) notFound();
  if (!options || !options.bookable) redirect(`/boats/${boatId}`);

  const session = await getSession();
  if (!session?.user) {
    const here = `/bookings/${boatId}/details?${new URLSearchParams(
      Object.entries(query).filter((e): e is [string, string] => typeof e[1] === "string")
    ).toString()}`;
    redirect(signInHref(here));
  }

  let startsAt = dateOf(one(query, "start"));
  let endsAt = dateOf(one(query, "end"));
  if (!startsAt || !endsAt) {
    const legacyStart = dateOf(one(query, "startDateTime"));
    const rate = options.rates.find((r) => r.rateId === one(query, "pricingTierId"));
    if (legacyStart && rate) {
      startsAt = legacyStart;
      endsAt = rateEndsAt(legacyStart, rate, options.timezone);
    }
  }
  if (!startsAt || !endsAt) redirect(`/boats/${boatId}`);
  const guests = Math.min(
    Math.max(
      1,
      Number.parseInt(one(query, "guests") ?? one(query, "numberOfPassengers") ?? "1", 10) || 1
    ),
    Math.max(1, options.capacity)
  );
  const offered = new Set((boat.boatAddOns ?? []).map((a) => a.addOnId));
  const picked = addOnsOf(one(query, "addOns")).filter((a) => offered.has(a.addOnId));

  let quote: BoatQuote;
  try {
    quote = await quoteBoatPrice({ boatId, startsAt, endsAt, guestCount: guests, addOns: picked });
  } catch {
    redirect(`/boats/${boatId}`);
  }

  return (
    <BookTripClient
      boat={{
        id: boat.id,
        name: boat.name,
        image: boat.mainImage ?? null,
        locationLabel: boat.locationLabel ?? null,
        addOns: (boat.boatAddOns ?? []).map((a) => ({
          id: a.id,
          addOnId: a.addOnId,
          name: a.name,
          priceCents: a.priceCents,
          isComplimentary: a.isComplimentary,
        })),
      }}
      initialQuote={quote}
      initialAddOns={picked}
      user={{ email: session.user.email, emailVerified: session.user.emailVerified }}
    />
  );
}
