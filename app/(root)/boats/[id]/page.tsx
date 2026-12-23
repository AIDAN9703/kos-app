import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BoatActions } from "@/features/boat-page/components/BoatActions";
import BoatDetails, { BOAT_KIND } from "@/features/boat-page/components/BoatDetails";
import { BoatGallery } from "@/features/boat-page/components/BoatGallery";
import { BoatQuestionForm } from "@/features/boat-page/components/BoatQuestionForm";
import { BookingCard } from "@/features/boat-page/components/BookingCard";
import { MobileBookingBar } from "@/features/boat-page/components/MobileBookingBar";
import { getPublicBoat, getPublicBoatIds } from "@/features/boats/boat.data";
import { boatPhotos } from "@/features/boats/domain/boat-api";
import { MyOfferLine } from "@/features/offers/components/public/MyOfferLine";
import { getBoatBookingOptions } from "@/features/payments/checkout.data";
import { formatCents } from "@/shared/money";

// Cached for 6 hours. A change to the boat, its rates or its calendar
// refreshes the page right away (boat.actions.ts).
export const revalidate = 21600;

/** The featured boats are built ahead of time; the rest on their first visit. */
export async function generateStaticParams() {
  try {
    const ids = await getPublicBoatIds({ featuredOnly: true });
    return ids.slice(0, 50).map((id) => ({ id }));
  } catch (error) {
    console.error("Couldn't list the boats to build ahead of time:", error);
    return [];
  }
}

interface BoatPageProps {
  params: Promise<{ id: string }>;
}

/**
 * The boat as the page shows it, and what a guest can book on it: read once
 * for the page and its metadata (both reads are cached per request). The
 * "from" price is the cheapest length a guest can really book, all in.
 */
async function loadBoat(id: string) {
  const [boat, options] = await Promise.all([getPublicBoat(id), getBoatBookingOptions(id)]);
  if (!boat) return null;
  return {
    boat,
    booking: options?.bookable ? options : null,
    title: boat.displayTitle || boat.name,
    photos: boatPhotos(boat.mainImage, boat.galleryImages),
  };
}

export async function generateMetadata({ params }: BoatPageProps): Promise<Metadata> {
  const { id } = await params;
  const loaded = await loadBoat(id);
  if (!loaded) return { title: "Boat not found" };
  const { boat, booking, title, photos } = loaded;

  const kind = BOAT_KIND[boat.category].toLowerCase();
  const price =
    booking?.fromCents != null
      ? `From ${formatCents(booking.fromCents, { showZeroCents: false })}, service fee included.`
      : "";
  const description = [
    `Charter the ${title}, a ${boat.lengthFt} ft ${kind}${boat.locationLabel ? ` in ${boat.locationLabel}` : ""}.`,
    price,
    boat.description?.trim().slice(0, 110) ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  const images = photos.slice(0, 1);

  return {
    title: `${title}: ${boat.lengthFt} ft ${kind} charter`,
    description,
    openGraph: { title: `${title} | KOS Yachts`, description, images, type: "website" },
    twitter: { card: "summary_large_image", title: `${title} | KOS Yachts`, description, images },
    alternates: { canonical: `https://www.kosyachts.com/boats/${boat.id}` },
  };
}

export default async function BoatPage({ params }: BoatPageProps) {
  const { id } = await params;
  const loaded = await loadBoat(id);
  if (!loaded) notFound();
  const { boat, booking, title, photos } = loaded;

  // What search engines read about the boat (schema.org Product).
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: title,
    description: boat.description,
    image: photos[0],
    brand: { "@type": "Brand", name: "KOS Yachts" },
    category: BOAT_KIND[boat.category],
    offers:
      booking?.fromCents != null
        ? {
            "@type": "AggregateOffer",
            lowPrice: booking.fromCents / 100,
            priceCurrency: "USD",
            availability: "https://schema.org/InStock",
            url: `https://www.kosyachts.com/boats/${boat.id}`,
          }
        : undefined,
    additionalProperty: [
      { "@type": "PropertyValue", name: "Length", value: `${boat.lengthFt} feet` },
      { "@type": "PropertyValue", name: "Capacity", value: `${boat.capacity} passengers` },
      ...(boat.locationLabel
        ? [{ "@type": "PropertyValue", name: "Location", value: boat.locationLabel }]
        : []),
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        // The description is written by owners: "<" is escaped so it can't close the script tag.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
        }}
      />

      <MyOfferLine />
      <div className="bg-background lg:pb-16">
        <div className="mx-auto flex max-w-[1200px] flex-col md:px-8 md:pt-10">
          {/* The name sits over the photos on desktop, under them on a phone. */}
          <div className="order-2 flex items-start justify-between gap-4 px-4 pt-5 md:order-1 md:px-0 md:pt-0 md:pb-6">
            <h1 className="text-display font-semibold text-foreground">{title}</h1>
            <BoatActions />
          </div>
          <div className="order-1 md:order-2">
            <BoatGallery images={photos} name={title} />
          </div>
        </div>

        <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-x-16 px-4 pt-6 md:px-8 md:pt-10 lg:grid-cols-[minmax(0,1fr)_23.5rem]">
          <BoatDetails
            boat={boat}
            title={title}
            booking={
              !booking ? "ask" : booking.rates.every((rate) => rate.instant) ? "instant" : "request"
            }
          />

          {/* The booking card rides along beside the details. On a phone it's the bar below. */}
          <aside className="hidden lg:block">
            <div className="sticky top-[calc(var(--header-h)+1.5rem)]">
              {booking ? (
                <BookingCard options={booking} />
              ) : (
                <div className="rounded-card bg-background p-6 shadow-raised">
                  <h2 className="text-lg font-semibold text-foreground">Ask about this boat</h2>
                  <p className="mt-1 mb-5 text-sm leading-6 text-muted-foreground">
                    {title} isn&apos;t bookable online yet. Tell us what you have in mind and
                    we&apos;ll reply within 24 hours.
                  </p>
                  <BoatQuestionForm boatId={boat.id} boatName={title} />
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* On a phone the booking card is a bar at the bottom of the screen. */}
        <MobileBookingBar boatId={boat.id} boatName={title} options={booking} />
      </div>
    </>
  );
}
