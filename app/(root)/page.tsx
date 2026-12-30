import { Suspense } from "react";
import { Loader2 } from "lucide-react";
import BrandsCarousel from "@/features/_marketing/landing/components/BrandsCarousel";
import ClientsShowcase from "@/features/_marketing/landing/components/ClientsShowcase";
import FeaturedFleet from "@/features/_marketing/landing/components/FeaturedFleet";
import HeroSection from "@/features/_marketing/landing/components/HeroSection";
import LocationsSection from "@/features/_marketing/landing/components/LocationsSection";
import RequestToBook from "@/features/_marketing/landing/components/RequestToBook";
import TestimonialsSection from "@/features/_marketing/landing/components/TestimonialsSection";
import ExperienceGallery from "@/features/_marketing/landing/components/ExperienceGallery";
import HeroSearchDock from "@/features/_marketing/landing/components/HeroSearchDock";
import { getTestimonials } from "@/features/_marketing/landing/actions/testimonials";
import { getFeaturedBoats } from "@/features/boats/boat.data";
import type { BoatCard } from "@/features/boats/boat.types";

const CONTAINER = "mx-auto w-full max-w-[1200px] px-4 sm:px-8";

async function HomeContent() {
  // Only the data fetch lives in try/catch — a try around JSX can't catch
  // child render errors anyway (that's what error boundaries are for).
  let featuredBoats: BoatCard[] | null = null;
  let reviewsResponse: Awaited<ReturnType<typeof getTestimonials>> | null = null;
  try {
    [featuredBoats, reviewsResponse] = await Promise.all([
      // A failed fleet query hides that section, not the whole page.
      getFeaturedBoats().catch((error): BoatCard[] => {
        console.error("Error loading featured boats:", error);
        return [];
      }),
      getTestimonials(),
    ]);
  } catch (error) {
    console.error("Error loading home page content:", error);
  }

  if (!featuredBoats || !reviewsResponse) {
    return (
      <>
        <HeroSection />
        <div className="py-16 text-center">
          <p className="text-gray-500">Unable to load content. Please try again later.</p>
        </div>
      </>
    );
  }

  return (
    <>
      <HeroSection />
      <HeroSearchDock />

      {/* The boats come first. The top margin clears the search bar, which sits in the
          page's flow here but is drawn pulled up over the hero (HeroSearchDock). */}
      <div className={`${CONTAINER} mt-[88px] sm:mt-[112px]`}>
        {featuredBoats.length > 0 && <FeaturedFleet boats={featuredBoats} />}
      </div>

      <ExperienceGallery />

      <div className={CONTAINER}>
        <ClientsShowcase />
        <LocationsSection />
        <BrandsCarousel />

        {reviewsResponse.success &&
          reviewsResponse.data &&
          reviewsResponse.data.reviews.length > 0 && (
            <TestimonialsSection reviews={reviewsResponse.data.reviews} />
          )}
      </div>

      <RequestToBook />
    </>
  );
}

export default function Home() {
  return (
    <main className="flex flex-col">
      <Suspense
        fallback={
          <div className="flex justify-center items-center min-h-screen">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        }
      >
        <HomeContent />
      </Suspense>
    </main>
  );
}
